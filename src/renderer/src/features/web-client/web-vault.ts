import {
  decodeHostVaultCodes,
  decodeHostVaultSecret,
  decodeHostVaultState,
  type VaultSaveInput,
} from "@openbot/contracts/ipc";
import { VAULT_IMPORT_CSV_LIMIT } from "@openbot/contracts/team-protocol/vault-import-v1";
import { VAULT_ROUTES } from "@openbot/contracts/team-protocol/vault-v1";
import { VAULT_V2_ROUTES } from "@openbot/contracts/team-protocol/vault-v2";
import { VAULT_V3_ROUTES } from "@openbot/contracts/team-protocol/vault-v3";
import { VAULT_V4_ROUTES } from "@openbot/contracts/team-protocol/vault-v4";
import { VAULT_V5_ROUTES } from "@openbot/contracts/team-protocol/vault-v5";
import { runTeamEffect } from "@openbot/team-client";
import { type HostVaultVersion, importHostVaultCsv } from "@openbot/team-client/team-admin-requests";
import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";
import { currentText } from "@openbot/ui/text";
import { Effect } from "effect";
import { remoteVaultCalls, type VaultCalls } from "../vault/vault-port";
import { chooseFiles } from "./web-channels-runtime";
import type { WebWorkspace } from "./web-client-context";

const ROUTES = {
  1: VAULT_ROUTES,
  2: VAULT_V2_ROUTES,
  3: VAULT_V3_ROUTES,
  4: VAULT_V4_ROUTES,
  5: VAULT_V5_ROUTES,
} as const;

const CODE_ROUTES = {
  3: VAULT_V3_ROUTES.codes,
  4: VAULT_V4_ROUTES.codes,
  5: VAULT_V5_ROUTES.codes,
} as const;

export function webVaultCalls(
  request: () => TeamApiRequest,
  workspace: Pick<WebWorkspace, "onHostEvent" | "onHostResync">,
  version: HostVaultVersion,
  importable = false,
): VaultCalls {
  const routes = ROUTES[version];
  const state = (value: unknown) => decodeHostVaultState(value, version >= 4, version >= 5);
  const post = <T>(path: string, decode: (value: unknown) => T, body: Parameters<TeamApiRequest>[3] = {}) =>
    request()("POST", path, decode, body);
  const reveal: VaultCalls["reveal"] = (secret) => post(routes.reveal, decodeHostVaultSecret, { ...secret });
  const importCsv = async () => {
    const send = request();
    const [file] = await chooseFiles({ multiple: false, accept: ".csv,text/csv" });
    if (!file) return null;
    if (file.size > VAULT_IMPORT_CSV_LIMIT * 4) throw new Error(currentText().t("error.vault.csvTooLarge"));
    const csv = await file.text();
    if (csv.length > VAULT_IMPORT_CSV_LIMIT) throw new Error(currentText().t("error.vault.csvTooLarge"));
    const { imported, skipped } = await runTeamEffect(
      importHostVaultCsv(send, csv).pipe(Effect.mapError((error) => error.cause)),
    );
    return { imported, skipped, state: await send("POST", routes.list, state, {}) };
  };
  return remoteVaultCalls(
    {
      list: () => post(routes.list, state),
      save: (input) => post(routes.save, state, saveBody(input)),
      remove: (id) => post(routes.delete, state, { id }),
      reveal,
      copy: (secret) =>
        navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": reveal(secret).then((value) => new Blob([value], { type: "text/plain" })),
          }),
        ]),
      reset: () => post(routes.reset, state),
      codes: async () =>
        version === 3 || version === 4 || version === 5
          ? post(CODE_ROUTES[version], decodeHostVaultCodes)
          : { codes: [] },
      ...(importable ? { importCsv } : {}),
    },
    (read) => {
      const stopEvents = workspace.onHostEvent((event) => {
        if (event.type === "vault-changed") read();
      });
      const stopResync = workspace.onHostResync(read);
      return () => {
        stopEvents();
        stopResync();
      };
    },
  );
}

function cardBody({ fillSites, limit, ...card }: Extract<VaultSaveInput, { kind: "card" }>) {
  return {
    ...card,
    ...(fillSites === undefined ? {} : { fillSites }),
    ...(limit === undefined ? {} : { limit: limit && { ...limit } }),
  };
}

function loginBody({ twoStepKey, ...login }: Extract<VaultSaveInput, { kind: "login" }>) {
  return twoStepKey === undefined ? login : { ...login, twoStepKey };
}

function saveBody(input: VaultSaveInput) {
  const { agents, ...body } =
    input.kind === "card" ? cardBody(input) : input.kind === "login" ? loginBody(input) : { ...input };
  return agents === undefined ? body : { ...body, agents };
}
