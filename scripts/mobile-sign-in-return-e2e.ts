import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".openbot-build/mobile-sign-in-return-e2e");
const MODULE = join(ROOT, "apps/mobile/modules/sign-in-return");
const KOTLIN = join(MODULE, "android/src/main/java/run/openbot/signinreturn/SignInReturnServer.kt");
const PATH = "/mcp-auth";
const STATE = "state-A_1~b c";
const QUERY = `state=${encodeURIComponent(STATE)}&code=4%2F0Ab&scope=a%20b`;

const SWIFT_HARNESS = `
import Foundation

let queue = DispatchQueue(label: "harness")
let server = SignInReturnServer(queue: queue)

func report(_ line: String) {
  print(line)
  fflush(stdout)
}

DispatchQueue.global().async {
  while let line = readLine() {
    let parts = line.components(separatedBy: "\\t")
    queue.sync {
      if parts[0] == "start", let target = SignInReturnTarget(port: Int(parts[1])!, path: parts[2], state: parts[3]) {
        server.start(target) { report($0 ? "listening" : "refused") }
      } else {
        server.stop()
        report("stopped")
      }
    }
  }
  exit(0)
}
dispatchMain()
`;

const KOTLIN_HARNESS = `
package run.openbot.signinreturn

fun main() {
  val server = SignInReturnServer()
  while (true) {
    val parts = (readlnOrNull() ?: return).split('\\t')
    if (parts[0] == "start") {
      try {
        server.start(SignInReturnTarget(parts[1].toInt(), parts[2], parts[3]))
        println("listening")
      } catch (error: Exception) {
        println("refused")
      }
    } else {
      server.stop()
      println("stopped")
    }
  }
}
`;

interface Answer {
  status: number | null;
  location: string | null;
}

const build = promisify(execFile);

async function buildSwift(): Promise<string[]> {
  const main = join(OUT, "main.swift");
  const binary = join(OUT, "sign-in-return");
  writeFileSync(main, SWIFT_HARNESS);
  await build("swiftc", ["-o", binary, join(MODULE, "ios/SignInReturnServer.swift"), main]);
  return [binary];
}

async function buildKotlin(compiler: string): Promise<string[]> {
  const main = join(OUT, "Harness.kt");
  const jar = join(OUT, "sign-in-return.jar");
  writeFileSync(main, KOTLIN_HARNESS);
  await build(compiler, [KOTLIN, main, "-include-runtime", "-d", jar]);
  return ["java", "-cp", jar, "run.openbot.signinreturn.HarnessKt"];
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (!address || typeof address === "string") throw new Error("No free port");
  return address.port;
}

async function open(port: number, host = "127.0.0.1"): Promise<Socket | null> {
  const socket = connect({ port, host });
  socket.setTimeout(3_000, () => socket.destroy(new Error("timeout")));
  return new Promise((done) => {
    socket.once("connect", () => done(socket));
    socket.once("error", () => done(null));
  });
}

async function send(port: number, chunks: string[]): Promise<Answer | "refused"> {
  const socket = await open(port);
  if (!socket) return "refused";
  let text = "";
  socket.on("data", (data) => {
    text += data.toString("latin1");
  });
  socket.on("error", () => undefined);
  const closed = once(socket, "close");
  for (const chunk of chunks) await new Promise<void>((done) => socket.write(chunk, () => done()));
  await closed;
  const status = /^HTTP\/1\.1 (\d{3}) /u.exec(text)?.[1];
  return { status: status ? Number(status) : null, location: /^Location: (.*)$/imu.exec(text)?.[1]?.trim() ?? null };
}

const request = (target: string, method = "GET") => [`${method} ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`];

async function drive(name: string, command: string[]) {
  const [program = "", ...args] = command;
  const child: ChildProcessWithoutNullStreams = spawn(program, args);
  child.stderr.pipe(process.stderr);
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const tell = async (...parts: (string | number)[]) => {
    child.stdin.write(`${parts.join("\t")}\n`);
    return String((await lines.next()).value);
  };
  const checks: { name: string; passed: boolean; got: unknown }[] = [];
  const check = (label: string, got: unknown, want: unknown) =>
    checks.push({ name: label, passed: JSON.stringify(got) === JSON.stringify(want), got });
  const port = await freePort();
  const start = () => tell("start", port, PATH, STATE);
  const notFound = { status: 404, location: null };
  const taken = { status: 303, location: `openbot://mcp-sign-in?${QUERY}` };
  try {
    check("listens on the port of the page", await start(), "listening");
    check("refuses another path", await send(port, request(`/other?${QUERY}`)), notFound);
    check("refuses another state", await send(port, request(`${PATH}?state=other&code=1`)), notFound);
    check("takes only the first state", await send(port, request(`${PATH}?state=other&${QUERY}`)), notFound);
    check("refuses a request with no query", await send(port, request(PATH)), notFound);
    check("refuses a POST", await send(port, request(`${PATH}?${QUERY}`, "POST")), notFound);
    const large = await send(port, [`GET ${PATH}?${QUERY}&x=${"a".repeat(20_000)}`]);
    check("drops a request that is too large", large, { status: null, location: null });
    const spare = await open(port);
    const slow = [`GET ${PATH}?${QUERY} HT`, "TP/1.1\r\nHost: localhost\r\n", "\r\n"];
    check("takes the return in pieces, past a spare connection", await send(port, slow), taken);
    spare?.destroy();
    check("takes one return only", await send(port, request(`${PATH}?${QUERY}`)), "refused");
    check("listens again on the same port", await start(), "listening");
    check("replaces a listener that is open", await start(), "listening");
    const denied = `error=access_denied&state=${encodeURIComponent(STATE).replaceAll("%20", "+")}`;
    check("takes a denied sign-in", await send(port, request(`${PATH}?${denied}`)), {
      status: 303,
      location: `openbot://mcp-sign-in?${denied}`,
    });
    check("listens before a stop", await start(), "listening");
    const outside = Object.values(networkInterfaces())
      .flat()
      .find((address) => address?.family === "IPv4" && !address.internal);
    if (outside) check("does not listen on the network", await open(port, outside.address), null);
    check("stops", await tell("stop"), "stopped");
    check("listens right after a stop", await start(), "listening");
    check("stops again", await tell("stop"), "stopped");
    check("refuses after a stop", await send(port, request(`${PATH}?${QUERY}`)), "refused");
    const other = createServer().listen(port, "127.0.0.1");
    await once(other, "listening");
    check("says that the port is in use", await start(), "refused");
    other.close();
  } finally {
    child.kill();
  }
  return { name, checks };
}

mkdirSync(OUT, { recursive: true });
const compiler = process.argv.find((argument) => argument.startsWith("--kotlinc="))?.slice("--kotlinc=".length);
const results = await Promise.all([
  ...(process.platform === "darwin" ? [buildSwift().then((command) => drive("ios", command))] : []),
  ...(compiler ? [buildKotlin(compiler).then((command) => drive("android", command))] : []),
]);
if (results.length === 0) throw new Error("Run this on macOS, or give --kotlinc=<path>.");
writeFileSync(join(OUT, "report.json"), `${JSON.stringify(results, null, 2)}\n`);
const failed = results.flatMap(({ name, checks }) =>
  checks.filter(({ passed }) => !passed).map((item) => ({ platform: name, ...item })),
);
for (const { name, checks } of results) process.stdout.write(`${name}: ${checks.length} checks\n`);
if (failed.length > 0) throw new Error(`Failed: ${JSON.stringify(failed, null, 2)}`);
process.stdout.write(`mobile-sign-in-return-e2e: passed\n`);
