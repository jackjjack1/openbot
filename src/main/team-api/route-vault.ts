import {
  VAULT_TEXT_LIMIT,
  type VaultCardPayment,
  type VaultCardSummary,
  type VaultItemSummary,
  type VaultLoginSummary,
  type VaultState,
} from "@openbot/contracts/ipc";
import {
  VAULT_CAPABILITY,
  VAULT_ROUTES,
  VAULT_WIRE_ITEM_LIMIT,
  VAULT_WIRE_NAME_LIMIT,
} from "@openbot/contracts/team-protocol/vault-v1";
import {
  VAULT_V2_CAPABILITY,
  VAULT_V2_ROUTES,
  VAULT_V2_WIRE_ITEM_LIMIT,
  VAULT_V2_WIRE_NAME_LIMIT,
} from "@openbot/contracts/team-protocol/vault-v2";
import {
  VAULT_V3_CAPABILITY,
  VAULT_V3_ROUTES,
  VAULT_V3_WIRE_ITEM_LIMIT,
  VAULT_V3_WIRE_NAME_LIMIT,
} from "@openbot/contracts/team-protocol/vault-v3";
import {
  VAULT_V4_CAPABILITY,
  VAULT_V4_ROUTES,
  VAULT_V4_WIRE_ITEM_LIMIT,
  VAULT_V4_WIRE_NAME_LIMIT,
} from "@openbot/contracts/team-protocol/vault-v4";
import {
  VAULT_V5_CAPABILITY,
  VAULT_V5_ROUTES,
  VAULT_V5_WIRE_FRAME_LIMIT,
  VAULT_V5_WIRE_ITEM_LIMIT,
  VAULT_V5_WIRE_NAME_LIMIT,
  VAULT_V5_WIRE_PAYMENT_LIMIT,
} from "@openbot/contracts/team-protocol/vault-v5";
import { isFixedSourceText, sourceText } from "@openbot/i18n/source";
import { runCauseEffect } from "../../backend/effect-boundary";
import { decodeVaultSaveInput, decodeVaultSecretRequest } from "../vault-inputs";
import type { TeamApiVault } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin, stringField } from "./request-helpers";

const V1_ROUTES: ReadonlySet<string> = new Set(Object.values(VAULT_ROUTES));
const V2_ROUTES: ReadonlySet<string> = new Set(Object.values(VAULT_V2_ROUTES));
const V3_ROUTES: ReadonlySet<string> = new Set(Object.values(VAULT_V3_ROUTES));
const V4_ROUTES: ReadonlySet<string> = new Set(Object.values(VAULT_V4_ROUTES));
const V5_ROUTES: ReadonlySet<string> = new Set(Object.values(VAULT_V5_ROUTES));

type VaultWireVersion = 1 | 2 | 3 | 4 | 5;

const WIRE = {
  1: { capability: VAULT_CAPABILITY, routes: VAULT_ROUTES, items: VAULT_WIRE_ITEM_LIMIT, name: VAULT_WIRE_NAME_LIMIT },
  2: {
    capability: VAULT_V2_CAPABILITY,
    routes: VAULT_V2_ROUTES,
    items: VAULT_V2_WIRE_ITEM_LIMIT,
    name: VAULT_V2_WIRE_NAME_LIMIT,
  },
  3: {
    capability: VAULT_V3_CAPABILITY,
    routes: VAULT_V3_ROUTES,
    items: VAULT_V3_WIRE_ITEM_LIMIT,
    name: VAULT_V3_WIRE_NAME_LIMIT,
  },
  4: {
    capability: VAULT_V4_CAPABILITY,
    routes: VAULT_V4_ROUTES,
    items: VAULT_V4_WIRE_ITEM_LIMIT,
    name: VAULT_V4_WIRE_NAME_LIMIT,
  },
  5: {
    capability: VAULT_V5_CAPABILITY,
    routes: VAULT_V5_ROUTES,
    items: VAULT_V5_WIRE_ITEM_LIMIT,
    name: VAULT_V5_WIRE_NAME_LIMIT,
  },
} as const;

function wireVersion(path: string): VaultWireVersion | null {
  if (V5_ROUTES.has(path)) return 5;
  if (V4_ROUTES.has(path)) return 4;
  if (V3_ROUTES.has(path)) return 3;
  if (V2_ROUTES.has(path)) return 2;
  return V1_ROUTES.has(path) ? 1 : null;
}

type WireItem =
  | Omit<VaultItemSummary, "agents">
  | Omit<VaultLoginSummary, "hasTwoStep" | "agents">
  | Omit<VaultCardSummary, "limit" | "spentTodayCents">;

function withoutCardLimit(item: VaultItemSummary): VaultItemSummary {
  if (item.kind !== "card") return item;
  const { limit: _limit, spentTodayCents: _spentTodayCents, ...released } = item;
  return released;
}

function wireItem(item: VaultItemSummary, version: VaultWireVersion): WireItem {
  const known = version >= 5 ? item : withoutCardLimit(item);
  const named = known.addedBy === undefined ? known : { ...known, addedBy: known.addedBy.slice(0, WIRE[version].name) };
  if (version >= 4) return named;
  const { agents: _agents, ...unscoped } = named;
  if (unscoped.kind !== "login" || version === 3) return unscoped;
  const { hasTwoStep: _hasTwoStep, ...released } = unscoped;
  return released;
}

function wireCardPayment({ requestId, cardId, amountCents, site, frames, item }: VaultCardPayment): VaultCardPayment {
  return {
    requestId: requestId.slice(0, VAULT_TEXT_LIMIT),
    cardId,
    amountCents,
    site: site.slice(0, VAULT_TEXT_LIMIT),
    frames: frames.slice(0, VAULT_V5_WIRE_FRAME_LIMIT).map((frame) => frame.slice(0, VAULT_TEXT_LIMIT)),
    item: item.slice(0, VAULT_TEXT_LIMIT),
  };
}

function wireState(
  state: VaultState,
  version: VaultWireVersion,
): { status: VaultState["status"]; items: WireItem[]; cardPayments?: VaultCardPayment[] } {
  return {
    status: state.status,
    items: state.items
      .filter((item) => version > 1 || item.kind !== "apiKey")
      .slice(0, WIRE[version].items)
      .map((item) => wireItem(item, version)),
    ...(version >= 5
      ? { cardPayments: (state.cardPayments ?? []).slice(-VAULT_V5_WIRE_PAYMENT_LIMIT).map(wireCardPayment) }
      : {}),
  };
}

export async function routeVault(
  context: TeamApiRequestContext,
  vault: TeamApiVault | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST") return "unmatched";
  const version = wireVersion(url.pathname);
  if (version === null) return "unmatched";
  if (!vault || !capabilities.has(WIRE[version].capability))
    throw new HttpError(400, sourceText("error.team.vaultUnsupported"));
  requireAdmin(member);
  const body = await readJson(request);
  const routes = WIRE[version].routes;
  const answer = (state: VaultState) => json(200, wireState(state, version));
  try {
    switch (url.pathname) {
      case routes.save:
        return answer(await runCauseEffect(vault.save(parse(() => decodeVaultSaveInput(body)))));
      case routes.delete: {
        const id = stringField(body, "id", false, 64);
        if (version === 1 && vault.state().items.some((item) => item.id === id && item.kind === "apiKey"))
          throw new HttpError(400, sourceText("error.vault.itemMissing"));
        return answer(await runCauseEffect(vault.delete(id)));
      }
      case routes.reveal:
        return json(200, { value: vault.reveal(parse(() => decodeVaultSecretRequest(body))) });
      case routes.reset:
        if (vault.state().status !== "unreadable")
          throw new HttpError(409, sourceText("error.team.vaultResetReadable"));
        return answer(await runCauseEffect(vault.reset()));
      case VAULT_V3_ROUTES.codes:
      case VAULT_V4_ROUTES.codes:
      case VAULT_V5_ROUTES.codes:
        return json(200, await runCauseEffect(vault.codes()));
      default:
        return answer(await runCauseEffect(vault.reload()));
    }
  } catch (error) {
    if (error instanceof Error && !(error instanceof HttpError) && isFixedSourceText(error.message))
      throw new HttpError(400, error.message);
    throw error;
  }
}

function parse<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : "Invalid Vault request.");
  }
}
