import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { writeWhenChanged } from "./opencode-agent-defaults";
import { OPENCODE_GO_PROVIDER } from "./opencode-config";

const logger = createOpenBotLogger("opencode-go-key-plugin");

const PLUGIN_ID = "openbot-go-key";

const PLUGIN_MANIFEST = `${JSON.stringify(
  {
    name: PLUGIN_ID,
    version: "1.0.0",
    private: true,
    type: "module",
    main: "./index.js",
    exports: { ".": "./index.js", "./server": "./index.js" },
  },
  null,
  2,
)}\n`;

const PLUGIN_SOURCE = `export default {
  id: ${JSON.stringify(PLUGIN_ID)},
  async setup(context) {
    await context.provider.transform((providers) => {
      if (!providers.get(${JSON.stringify(OPENCODE_GO_PROVIDER)})) return;
      providers.update(${JSON.stringify(OPENCODE_GO_PROVIDER)}, (provider) => {
        provider.integrationID = ${JSON.stringify(PLUGIN_ID)};
      });
    });
  },
};
`;

export function openCodeKeepsOwnGoKey(cliVersion: string): boolean {
  return Number.parseInt(cliVersion, 10) >= 2;
}

export function openCodeGoKeyPlugin(stateDirectory: string | undefined, cliVersion: string): string | null {
  if (!stateDirectory || !openCodeKeepsOwnGoKey(cliVersion)) return null;
  const folder = join(stateDirectory, "opencode", PLUGIN_ID);
  try {
    writeWhenChanged(folder, "index.js", PLUGIN_SOURCE);
    writeWhenChanged(folder, "package.json", PLUGIN_MANIFEST);
  } catch (cause) {
    logger.warn("OpenBot could not write the plugin that makes OpenCode use the saved Go key.", toLogValue(cause));
    return null;
  }
  return pathToFileURL(folder).href;
}
