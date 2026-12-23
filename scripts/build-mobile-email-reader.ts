import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const directory = resolve(import.meta.dirname, "../apps/mobile/src/features/email/components");
const output = resolve(directory, "email-reader-script.generated.ts");

async function readerScriptModule() {
  const result = await Bun.build({
    entrypoints: [resolve(directory, "email-reader-page.ts")],
    target: "browser",
    format: "iife",
    minify: true,
  });
  const [script] = result.outputs;
  if (!result.success || !script) throw new Error("Cannot generate the email reader script.");
  const text = (await script.text()).replace(/<\/script/giu, "<\\/script");
  const literal = JSON.stringify(text).replaceAll("${", "$\\u007b");
  const biome = resolve(import.meta.dirname, "../node_modules/.bin/biome");
  return execFileSync(biome, ["format", `--stdin-file-path=${output}`], {
    input: `export const EMAIL_READER_SCRIPT = ${literal};\n`,
    encoding: "utf8",
  });
}

export async function checkReaderScript() {
  if ((await readFile(output, "utf8")) !== (await readerScriptModule()))
    throw new Error("Run bun run mobile:build:email-reader to update the mobile email reader script.");
}

if (import.meta.main) {
  if (process.argv.includes("--check")) await checkReaderScript();
  else await writeFile(output, await readerScriptModule());
}
