#!/usr/bin/env node
// @ts-check
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { text as consumeText } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";

const USAGE = `Usage:
  openbot-cli list [--json]
  openbot-cli run <agent> <task|-> [--wait] [--timeout 30m] [--id <key>] [--json]
  openbot-cli status <agent> <deliveryId> [--json]
  openbot-cli agent set-account <agent> <accountId|default> [--json]
  openbot-cli agent set-model <agent> <model> [--effort <effort>] [--provider <provider>] [--json]
  openbot-cli agent new-chat <agent> [--json]
  openbot-cli agent create <agent> <name> --description <text> --task <text|-> [--title <text>]
                           [--model <model>] [--provider <provider>] [--effort <effort>] [--id <key>] [--json]
  openbot-cli agent profile <agent> [--name <name>] [--title <text>] [--description <text>] [--json]
  openbot-cli agent instructions <agent> [--set <file|->] [--json]
  openbot-cli routine list <agent> [--json]
  openbot-cli routine create <agent> <name> --instruction <text|-> --schedule <json> [--timezone <zone>] [--paused] [--json]
  openbot-cli routine update <agent> <routineId> [--name <name>] [--instruction <text|->] [--schedule <json>]
                             [--pause | --resume] [--json]
  openbot-cli routine delete <agent> <routineId> [--json]

<agent> is an agent ID or an agent name. Only agents with Local scripts on are found.
A task or an instruction of "-" is read from standard input.
"agent create" makes a teammate of <agent>: it gets the agent's model, account and access limits.
A schedule is JSON, for example '{"kind":"daily","time":"09:00"}' or '{"kind":"custom","expression":"0 9 * * 1-5"}'.

Exit codes: 0 done, 1 the turn failed or OpenBot refused, 2 wrong command line,
3 the agent waits for a person, 4 timed out (the work continues), 5 OpenBot cannot be reached
or the agent was not found.

When OpenBot restarts during a wait, the CLI reads the new URL and token and continues.`;

const EXIT = { done: 0, failed: 1, usage: 2, needsPerson: 3, timedOut: 4, unreachable: 5 };
const CREATE_TIMEOUT_MS = 120_000;

/** @typedef {{id:string, name:string}} Agent */
/** @typedef {{token:string,url:string}} Connection */
/** @typedef {Map<string, true|string>} Options */
/** @typedef {{status:string,id:string,error?:string|null,answer?:string|null,state?:string}} Delivery */

class CliError extends Error {
  /** @param {string} message @param {number} exitCode @param {boolean} [stale] */
  constructor(message, exitCode, stale) {
    super(message);
    this.exitCode = exitCode;
    this.stale = stale === true;
  }
}

function settingsDirectory() {
  switch (process.platform) {
    case "win32":
      return process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    case "darwin":
      return join(homedir(), "Library", "Application Support");
    default:
      return process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  }
}

async function connection() {
  const folder = process.env.OPENBOT_AUTOMATION_DIR || join(settingsDirectory(), "OpenBot", "automation");
  try {
    const url = await readFile(join(folder, "url"), "utf8");
    const token = await readFile(join(folder, "token"), "utf8");
    return { token: token.trim(), url: url.trim() };
  } catch {
    throw new CliError(
      `OpenBot is not running, or no agent has Local scripts on (no files in ${folder}).`,
      EXIT.unreachable,
    );
  }
}

/** @param {Connection} target @param {"GET"|"POST"} method @param {string} path @param {unknown} [body] @param {number} [timeout] */
async function request(target, method, path, body, timeout = 30000) {
  const payload = JSON.stringify(body);
  for (let attempt = 0; ; attempt++) {
    const headers = new Headers();
    headers.set("Authorization", `Bearer ${target.token}`);
    if (payload !== undefined) headers.set("Content-Type", "application/json");
    const reply = await fetch(target.url + path, {
      method,
      headers,
      body: payload,
      signal: AbortSignal.timeout(timeout),
    }).catch(() => undefined);
    const data = await reply?.json().catch((cause) => {
      if (cause instanceof SyntaxError) return null;
      throw cause;
    });
    if (reply?.ok) return data;
    const message = reply
      ? typeof data?.error === "string"
        ? data.error
        : `HTTP ${reply.status}`
      : `OpenBot does not answer at ${target.url}.`;
    if (reply && reply.status !== 401) {
      throw new CliError(message, reply.status === 403 ? EXIT.unreachable : EXIT.failed);
    }
    const next = attempt === 0 ? await connection().catch(() => undefined) : undefined;
    if (!next || (next.token === target.token && next.url === target.url)) {
      throw new CliError(message, EXIT.unreachable, true);
    }
    target.token = next.token;
    target.url = next.url;
  }
}

/** @param {Connection} target @returns {Promise<Agent[]>} */
function listAgents(target) {
  return request(target, "GET", "/v1/agents");
}

/** @param {Connection} target @param {string} reference */
async function findAgent(target, reference) {
  const key = reference.trim().toLocaleLowerCase();
  let selected;
  let count = 0;
  for (const agent of await listAgents(target)) {
    if (reference === agent.id) return agent;
    if (key !== agent.name.trim().toLocaleLowerCase()) continue;
    selected = agent;
    count++;
  }
  if (count === 1 && selected) return selected;
  const reason = count
    ? `${count} agents are named "${reference}". Use the agent ID.`
    : `No agent "${reference}" with Local scripts on. Run "openbot-cli list".`;
  throw new CliError(reason, count ? EXIT.usage : EXIT.unreachable);
}

/** @param {string} input */
function waitLimit(input) {
  const parts = /^(\d+)([hms]?)$/u.exec(input.trim());
  if (!parts) throw new CliError(`"${input}" is not a duration such as 90s, 5m or 2h.`, EXIT.usage);
  return Number(parts[1]) * 1000 * (parts[2] === "h" ? 3600 : parts[2] === "m" ? 60 : 1);
}

const switches = new Set("json wait help paused pause resume".split(" "));
const argumentsWithValues = new Set(
  "timeout id effort provider model name title description task set instruction schedule timezone".split(" "),
);

/** @param {string[]} input */
function argumentsOf(input) {
  /** @type {Options} */
  const flags = new Map();
  const words = [];
  const args = input.values();
  for (const part of args) {
    if (part === "--") {
      words.push(...args);
      break;
    }
    if (!part.startsWith("--")) {
      words.push(part);
      continue;
    }
    const option = part.slice(2);
    if (switches.has(option)) flags.set(part, true);
    else if (argumentsWithValues.has(option)) {
      const arg = args.next();
      if (arg.done) throw new CliError(`${part} needs a value.`, EXIT.usage);
      flags.set(part, arg.value);
    } else throw new CliError(`Unknown option ${part}.`, EXIT.usage);
  }
  return { words, flags };
}

function readStdin() {
  return consumeText(process.stdin);
}

/** @param {string} status */
function finished(status) {
  return ["failed", "cancelled", "interrupted", "completed"].includes(status);
}

/** @param {Connection} target @param {Agent} agent @param {string} id @param {number | undefined} wait */
async function deliveryState(target, agent, id, wait) {
  const path = agentPath(agent);
  const deadline = Date.now() + (wait ?? 0);
  for (;;) {
    let current;
    try {
      current = await request(target, "GET", `${path}/deliveries/${encodeURIComponent(id)}`);
      if (finished(current.status))
        return { data: current, code: current.status === "completed" ? EXIT.done : EXIT.failed };
      if (wait === undefined) return { data: current, code: EXIT.done };
      if (["queued", "running"].includes(current.status)) {
        const pending = await request(target, "GET", `${path}/pending`);
        const holdsTurn = pending.prompts.some((/** @type {{ detached?: true }} */ prompt) => !prompt.detached);
        if (pending.approvals.length || holdsTurn || pending.browserTakeovers.length) {
          return { data: { ...current, pending, state: "needs-person" }, code: EXIT.needsPerson };
        }
      }
    } catch (issue) {
      if (!(issue instanceof CliError && issue.stale && wait !== undefined && deadline > Date.now())) throw issue;
    }
    const left = deadline - Date.now();
    if (left <= 0) return { data: { ...current, state: "timed-out" }, code: EXIT.timedOut };
    await delay(Math.min(left, 2000));
  }
}

/** @param {string} reference */
async function selectAgent(reference) {
  const target = await connection();
  const agent = await findAgent(target, reference);
  return { agent, target };
}

/** @param {string[]} args @param {Options} flags @param {number} limit */
async function submit(args, flags, limit) {
  const [name, input] = args;
  if (args.length !== 2 || !name || input === undefined) throw new CliError(USAGE, EXIT.usage);
  const task = await textOrStdin(input);
  if (!task.trim()) throw new CliError("The task is empty.", EXIT.usage);
  const { agent, target } = await selectAgent(name);
  const receipt = await request(target, "POST", `${agentPath(agent)}/messages`, {
    clientMessageId: flagText(flags, "--id") ?? `cli-${randomUUID()}`,
    text: task,
  });
  const queued = receipt.deliveries.find(
    (/** @type {{recipientAgentId:string}} */ delivery) => delivery.recipientAgentId === agent.id,
  );
  if (!queued) throw new CliError("OpenBot did not queue the message.", EXIT.failed);
  const result = { messageId: receipt.messageId, agent, deliveryId: queued.id };
  if (flags.has("--wait")) {
    const { data, code } = await deliveryState(target, agent, queued.id, limit);
    return { exitCode: code, text: describeDelivery(agent, data), result: { ...result, ...data } };
  }
  return {
    exitCode: EXIT.done,
    result: { ...result, status: queued.status },
    text: `Queued for ${agent.name}: delivery ${queued.id} (${queued.status}).`,
  };
}

/** @param {string[]} args @param {Options} flags */
async function updateAgent(args, flags) {
  const [action, name, value] = args;
  if (["profile", "create", "instructions"].includes(action)) return agentSetupCommand(args, flags);
  if (!name) throw new CliError(USAGE, EXIT.usage);
  if (action === "new-chat" && args.length === 2) {
    const { target, agent } = await selectAgent(name);
    await request(target, "POST", `${agentPath(agent)}/context/clear`);
    return {
      result: { cleared: true, agent },
      text: `${agent.name}: new chat started. The agent forgets the chat above; its setup stays.`,
      exitCode: EXIT.done,
    };
  }
  if (!value || args.length !== 3 || !["set-account", "set-model"].includes(action))
    throw new CliError(USAGE, EXIT.usage);
  const settings =
    action === "set-account"
      ? { providerAccountId: value }
      : { model: value, reasoningEffort: flagText(flags, "--effort"), provider: flagText(flags, "--provider") };
  const { target, agent } = await selectAgent(name);
  const saved = await request(target, "POST", `${agentPath(agent)}/settings`, settings);
  const { provider, model, reasoningEffort, providerAccountId } = saved;
  const account = providerAccountId ?? "default";
  const text = `${saved.name}: ${provider} ${model} (${reasoningEffort}), account ${account}.`;
  return { text, result: { agent: saved }, exitCode: EXIT.done };
}

/** @param {string[]} words @param {Options} flags */
async function execute(words, flags) {
  const [verb, ...args] = words;
  if (flags.has("--help") || !verb) throw new CliError(USAGE, verb ? EXIT.done : EXIT.usage);
  const limit = waitLimit(flagText(flags, "--timeout") ?? "30m");
  switch (verb) {
    case "routine":
      return routineCommand(args, flags);
    case "agent":
      return updateAgent(args, flags);
    case "run":
      return submit(args, flags, limit);
    case "list": {
      if (args.length) break;
      const agents = await listAgents(await connection());
      const lines = agents.map(({ id, name }) => [id, name].join("\t"));
      return { text: lines.join("\n"), result: { agents }, exitCode: EXIT.done };
    }
    case "status": {
      const [reference, id] = args;
      if (!id || !reference || args.length !== 2) break;
      const { target, agent } = await selectAgent(reference);
      const { data, code } = await deliveryState(target, agent, id, undefined);
      return { text: describeDelivery(agent, data), result: { agent, ...data }, exitCode: code };
    }
  }
  throw new CliError(USAGE, EXIT.usage);
}

/**
 * @param {Map<string, string | true>} flags
 * @param {string} name
 * @returns {string | undefined}
 */
function flagText(flags, name) {
  const value = flags.get(name);
  return typeof value === "string" ? value : undefined;
}

/** @param {string} value */
async function textOrStdin(value) {
  return value === "-" ? readStdin() : value;
}

/** @param {string} value */
function schedule(value) {
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  throw new CliError(`--schedule must be a JSON object such as '{"kind":"daily","time":"09:00"}'.`, EXIT.usage);
}

/** @param {{ id: string, name: string }} agent */
const agentPath = (agent) => `/v1/agents/${encodeURIComponent(agent.id)}`;

/**
 * @param {string[]} rest
 * @param {Map<string, string | true>} flags
 * @returns {Promise<{ result: any, exitCode: number, text: string }>}
 */
async function agentSetupCommand(rest, flags) {
  const [action, reference, name] = rest;
  if (!reference) throw new CliError(USAGE, EXIT.usage);
  if (action === "create") {
    const description = flagText(flags, "--description");
    const task = flagText(flags, "--task");
    if (!name || rest.length > 3 || !description || task === undefined) throw new CliError(USAGE, EXIT.usage);
    const initialMessage = await textOrStdin(task);
    if (!initialMessage.trim()) throw new CliError("The task is empty.", EXIT.usage);
    const title = flagText(flags, "--title");
    const model = flagText(flags, "--model");
    const provider = flagText(flags, "--provider");
    const effort = flagText(flags, "--effort");
    const target = await connection();
    const parent = await findAgent(target, reference);
    const operationId = flagText(flags, "--id") ?? `cli-${randomUUID()}`;
    const body = {
      name,
      description,
      initialMessage,
      operationId,
      ...(title === undefined ? {} : { title }),
      ...(model === undefined ? {} : { model }),
      ...(provider === undefined ? {} : { provider }),
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    };
    const created = await request(target, "POST", `${agentPath(parent)}/agents`, body, CREATE_TIMEOUT_MS).catch(
      (error) => {
        if (!(error instanceof CliError) || !error.stale) throw error;
        throw new CliError(
          `${error.message} To try again without a second agent, add --id ${operationId}.`,
          error.exitCode,
        );
      },
    );
    const access = created.localScripts
      ? "Local scripts are on."
      : "Local scripts are off: turn them on in its settings to use it here.";
    return {
      result: { agent: created },
      exitCode: EXIT.done,
      text: `Created ${created.name} (${created.id}): ${created.provider} ${created.model}. ${access}`,
    };
  }
  if (rest.length > 2) throw new CliError(USAGE, EXIT.usage);
  const target = await connection();
  const agent = await findAgent(target, reference);
  if (action === "profile") {
    const body = Object.fromEntries(
      ["name", "title", "description"].flatMap((key) => {
        const value = flagText(flags, `--${key}`);
        return value === undefined ? [] : [[key, value]];
      }),
    );
    if (Object.keys(body).length === 0) throw new CliError(USAGE, EXIT.usage);
    const updated = await request(target, "POST", `${agentPath(agent)}/profile`, body);
    return {
      result: { agent: updated },
      exitCode: EXIT.done,
      text: `${updated.name}: ${updated.title || "no title"}. ${updated.description}`,
    };
  }
  const source = flagText(flags, "--set");
  if (source === undefined) {
    const file = await request(target, "GET", `${agentPath(agent)}/instructions`);
    return { result: { agent, instructions: file }, exitCode: EXIT.done, text: file.text };
  }
  const text = source === "-" ? await readStdin() : await readFile(source, "utf8").catch(() => null);
  if (text === null) throw new CliError(`Cannot read ${source}.`, EXIT.usage);
  const file = await request(target, "POST", `${agentPath(agent)}/instructions`, { text });
  return {
    result: { agent, instructions: file },
    exitCode: EXIT.done,
    text: `${agent.name}: ${file.fileName} saved (${file.text.length} characters).`,
  };
}

/**
 * @param {string[]} rest
 * @param {Map<string, string | true>} flags
 * @returns {Promise<{ result: any, exitCode: number, text: string }>}
 */
async function routineCommand(rest, flags) {
  const [action, reference, second] = rest;
  if (!reference) throw new CliError(USAGE, EXIT.usage);
  if (action === "list") {
    if (rest.length > 2) throw new CliError(USAGE, EXIT.usage);
    const target = await connection();
    const agent = await findAgent(target, reference);
    /** @type {Array<{ id: string, name: string, active: boolean }>} */
    const routines = await request(target, "GET", `${agentPath(agent)}/routines`);
    return {
      result: { agent, routines },
      exitCode: EXIT.done,
      text: routines.map((routine) => `${routine.id}\t${routine.active ? "on" : "paused"}\t${routine.name}`).join("\n"),
    };
  }
  if (!second || rest.length > 3) throw new CliError(USAGE, EXIT.usage);
  if (action === "delete") {
    const target = await connection();
    const agent = await findAgent(target, reference);
    await request(target, "POST", `${agentPath(agent)}/routines/${encodeURIComponent(second)}/delete`);
    return {
      result: { agent, deleted: second },
      exitCode: EXIT.done,
      text: `${agent.name}: routine ${second} deleted.`,
    };
  }
  const instruction = flagText(flags, "--instruction");
  const scheduleText = flagText(flags, "--schedule");
  if (action !== "create" && action !== "update") throw new CliError(USAGE, EXIT.usage);
  if (action === "create" && (instruction === undefined || scheduleText === undefined))
    throw new CliError(USAGE, EXIT.usage);
  if (flags.has("--pause") && flags.has("--resume")) throw new CliError(USAGE, EXIT.usage);
  /** @type {Record<string, unknown>} */
  const body = {
    ...(instruction === undefined ? {} : { instruction: await textOrStdin(instruction) }),
    ...(scheduleText === undefined ? {} : { schedule: schedule(scheduleText) }),
  };
  let path;
  if (action === "create") {
    const timezone = flagText(flags, "--timezone");
    Object.assign(body, {
      name: second,
      active: !flags.has("--paused"),
      ...(timezone === undefined ? {} : { timezone }),
    });
    path = "routines";
  } else {
    const name = flagText(flags, "--name");
    Object.assign(body, {
      ...(name === undefined ? {} : { name }),
      ...(flags.has("--pause") ? { active: false } : flags.has("--resume") ? { active: true } : {}),
    });
    if (Object.keys(body).length === 0) throw new CliError(USAGE, EXIT.usage);
    path = `routines/${encodeURIComponent(second)}`;
  }
  const target = await connection();
  const agent = await findAgent(target, reference);
  const routine = await request(target, "POST", `${agentPath(agent)}/${path}`, body);
  return {
    result: { agent, routine },
    exitCode: EXIT.done,
    text: `${agent.name}: routine ${routine.name} (${routine.id}) ${routine.active ? "on" : "paused"}.`,
  };
}

/** @param {Agent} agent @param {Delivery} delivery */
function describeDelivery(agent, delivery) {
  const { name, id } = agent;
  const { status, state, answer, error } = delivery;
  if (state === "timed-out") return `Timed out while ${name} works (${status}). Delivery ${delivery.id} continues.`;
  if (state === "needs-person")
    return `${name} waits for a person: answer in OpenBot, then run "openbot-cli status ${id} ${delivery.id}".`;
  if (status === "completed") return answer ?? `${name} finished with no answer.`;
  if (!finished(status)) return `${name}: ${status}.`;
  const summary = error ? `${status}: ${error}` : status;
  return [`${name}: ${summary}`, answer].filter(Boolean).join("\n");
}

async function runCli() {
  let structured = false;
  try {
    const { words, flags } = argumentsOf(process.argv.slice(2));
    structured = flags.has("--json");
    const { exitCode, result, text } = await execute(words, flags);
    console.log(structured ? JSON.stringify({ ok: exitCode === 0, exitCode, ...result }) : text);
    return exitCode;
  } catch (cause) {
    const exitCode = cause instanceof CliError ? cause.exitCode : EXIT.failed;
    const error = cause instanceof Error ? cause.message : String(cause);
    if (structured) console.log(JSON.stringify({ ok: exitCode === 0, exitCode, error }));
    else if (exitCode) console.error(error);
    else console.log(error);
    return exitCode;
  }
}

process.exitCode = await runCli();
