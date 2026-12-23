import { execFileSync } from "node:child_process";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";

const logger = createOpenBotLogger("pool-operator-environment");
const HOST_PATTERN = /^root@[A-Za-z0-9.-]{1,253}$/u;
const PRINTABLE_PATTERN = /^[\x20-\x7e]+$/u;
const INSTALL = `set -euo pipefail
umask 077
install -d -m 0700 /etc/openbot-pool-operator
cat >/etc/openbot-pool-operator/environment.new
mv -f /etc/openbot-pool-operator/environment.new /etc/openbot-pool-operator/environment`;
const OPERATOR_KEYS_HOST = "root@localhost";

const SOURCE_OF_NAME = {
  CLOUDFLARE_ACCOUNT_ID: "CLOUDFLARE_ACCOUNT_ID",
  CLOUDFLARE_API_TOKEN: "POOL_OPERATOR_CLOUDFLARE_API_TOKEN",
  LEASEWEB_API_KEY_NL: "LEASEWEB_API_KEY_NL",
  LEASEWEB_API_KEY_DE: "LEASEWEB_API_KEY_DE",
  LEASEWEB_API_KEY_US: "LEASEWEB_API_KEY_US",
  CONTABO_CLIENT_ID: "CONTABO_CLIENT_ID",
  CONTABO_CLIENT_SECRET: "CONTABO_CLIENT_SECRET",
  CONTABO_API_USER: "CONTABO_API_USER",
  CONTABO_API_PASSWORD: "CONTABO_API_PASSWORD",
  HOSTED_POOL_ALERT_WEBHOOK_URL: "HOSTED_POOL_ALERT_WEBHOOK_URL",
};

export function operatorEnvironment(source: NodeJS.ProcessEnv): string {
  const lines = Object.entries(SOURCE_OF_NAME).map(([name, sourceName]) => {
    const value = source[sourceName];
    if (!value) throw new Error(`${sourceName} is not in the environment.`);
    if (!PRINTABLE_PATTERN.test(value)) throw new Error(`${sourceName} has a character that is not printable ASCII.`);
    return `${name}="${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  });
  return `${[...lines, `OPERATOR_KEYS_HOST="${OPERATOR_KEYS_HOST}"`].join("\n")}\n`;
}

function send(host: string, command: string, input: string) {
  execFileSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=20", host, command], {
    input,
    stdio: ["pipe", "ignore", "inherit"],
  });
}

function main(args: string[]) {
  const [host] = args;
  if (args.length !== 1 || !host || !HOST_PATTERN.test(host)) throw new Error("Usage: environment.ts root@<host>");
  const environment = operatorEnvironment(process.env);
  send(host, INSTALL, environment);
  logger.info(`${host} has the settings of the pool operator.`);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    logger.error("The settings were not sent.", toLogValue(error));
    process.exitCode = 1;
  }
}
