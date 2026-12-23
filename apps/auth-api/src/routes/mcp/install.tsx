import {
  type McpInstallRequest,
  OPENBOT_MCP_INSTALL_ORIGIN,
  OPENBOT_MCP_INSTALL_PATH,
  parseMcpInstallUrl,
} from "@openbot/contracts/mcp-install-links";
import { createFileRoute } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { getRequestUrl } from "@tanstack/solid-start/server";
import { McpInstallPage } from "../../components/transactional/McpInstallPage";
import { mcpInstallText } from "../../components/transactional/page-text";
import { loadPageText } from "../../lib/page-text";

const requestSearch = createIsomorphicFn()
  .server(() => getRequestUrl().search)
  .client(() => window.location.search);

function readInstallRequest(search: string): McpInstallRequest {
  return (
    parseMcpInstallUrl(`${OPENBOT_MCP_INSTALL_ORIGIN}${OPENBOT_MCP_INSTALL_PATH}${search}`) ?? {
      status: "refused",
      reason: "config",
      name: null,
    }
  );
}

export const Route = createFileRoute("/mcp/install")({
  loader: async ({ context }) => {
    const request = readInstallRequest(requestSearch());
    const serverName = request.status === "ready" ? request.server.name : "";
    const page = await loadPageText(context.locale, (t) => mcpInstallText(t, serverName));
    return { ...page, request };
  },
  head: ({ loaderData }) => ({
    meta: [
      ...(loaderData ? [{ title: loaderData.text.pageTitle }] : []),
      { name: "robots", content: "noindex, nofollow, noarchive" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  headers: () => ({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  }),
  component: McpInstall,
});

function McpInstall() {
  const page = Route.useLoaderData();
  return <McpInstallPage request={page().request} lang={page().lang} text={page().text} />;
}
