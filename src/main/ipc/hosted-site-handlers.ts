import { parseHostedSiteList } from "@openbot/contracts/hosted-sites";
import type { HostedSiteList } from "@openbot/contracts/ipc";
import type { TeamCurrentCapability } from "@openbot/contracts/team-protocol/current";
import { HOSTED_SITES_CAPABILITY, HOSTED_SITES_ROUTES } from "@openbot/contracts/team-protocol/hosted-sites-v1";
import { sourceText } from "@openbot/i18n/source";
import type { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { HostedSiteDesktopService } from "../hosted-site-service";
import { acceptEmpty, type ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import { parseDeleteHostedSite } from "./app-inputs";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";

function decodeRemoteSiteList(value: unknown): HostedSiteList {
  const list = parseHostedSiteList(value);
  if (!list) throw new Error("The host returned an invalid site list.");
  return list;
}

interface HostedSiteRemoteServers {
  supportsCapability(serverId: string, capability: TeamCurrentCapability): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

export interface HostedSiteIpcDependencies {
  hostedSites: HostedSiteDesktopService;
  remoteServers: HostedSiteRemoteServers;
}

export function hostedSiteIpcHandlers({
  hostedSites,
  remoteServers,
}: HostedSiteIpcDependencies): Pick<IpcGroupHandlers, "hostedSites"> {
  function requireRemoteSupport(serverId: string): void {
    if (!remoteServers.supportsCapability(serverId, HOSTED_SITES_CAPABILITY))
      throw new Error(sourceText("error.team.hostedSitesUnsupported"));
  }

  return {
    hostedSites: {
      list: scopedQueryHandler({
        local: () => runCauseEffect(hostedSites.list()),
        remote: (serverId) => {
          requireRemoteSupport(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, HOSTED_SITES_ROUTES.list, decodeRemoteSiteList, {
              method: "POST",
              body: {},
            }),
          );
        },
      }),
      delete: scopedHandler(parseDeleteHostedSite, {
        local: ({ siteId }) => runCauseEffect(hostedSites.delete(siteId)),
        remote: ({ siteId }, serverId) => {
          requireRemoteSupport(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, HOSTED_SITES_ROUTES.remove, acceptEmpty, {
              method: "POST",
              body: { siteId },
            }),
          );
        },
      }),
    },
  };
}
