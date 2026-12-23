import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Deferred, Effect } from "effect";
import { MeetChatReplies } from "../src/backend/agent/meet-chat";

const output = resolve(import.meta.dirname, "../.openbot-build/meet-name-e2e");
const question = "what did we decide about the budget?";
const answered: readonly [agent: string, speech: string, participants?: string[]][] = [
  ["Jon", `Hey Jon, ${question}`, ["Jon Smith"]],
  ["Jon", `Hey John, ${question}`, ["Jon", "Alex"]],
  ["Jon", `John, ${question}`],
  ["Jon", `Hey John ${question}`],
  ["Jon", `Hey OpenBot, ${question}`, ["John Smith"]],
  ["Jon", `Hey openpot, ${question}`],
  ["Sara", `Hey Sarah, ${question}`],
  ["Mat", `Hey Matt, ${question}`],
  ["Ana", `Hey Anna, ${question}`],
  ["Eliot", `Hey Elliot, ${question}`],
  ["Mayko", `Hey Meiko, ${question}`],
  ["Mayko", `Hey Mako, ${question}`],
  ["Mayko", `Hey Majko, ${question}`],
  ["Marc", `Hey Mark, ${question}`],
  ["Erik", `Hey Eric, ${question}`],
  ["Sofia", `Hey Sophia, ${question}`],
  ["Lukas", `Hey Lucas, ${question}`],
  ["Filip", `Hey Philip, ${question}`],
  ["Niko", `Hey Nico, ${question}`],
  ["Izabel", `Hey Isabel, ${question}`],
  ["Aleksander", `Hey Alexander, ${question}`],
  ["Aron", `Hey Aaron, ${question}`],
  ["Tomas", `Hey Thomas, ${question}`],
  ["Kristina", `Hey Christina, ${question}`],
  ["Łukasz", `Hey Lukasz, ${question}`],
  ["Zoë", `Hey Zoe, ${question}`],
  ["Mayko · Sales", `Hey Meiko Sales, ${question}`, ["Mayko · Sales (You)"]],
  ["Mary-Ann", `Hey Mary Ann, ${question}`],
  ["🤖 Jon", `Hey Jon, ${question}`, ["🤖 Jon (You)"]],
];
const greetings: readonly [language: string, unknownWord: string, greetings: string[]][] = [
  ["en", "Maybe ", ["Hey ", "Hi, ", "Hello ", "Good morning, "]],
  ["de", "Vielleicht ", ["Hallo ", "Guten Tag, "]],
  ["es", "Quizás ", ["Hola ", "¡Hola, ", "Buenos días, ", "¡Hola! ¿"]],
  ["fr", "Peut-être ", ["Salut ", "Bonjour, ", "Hé "]],
  ["it", "Forse ", ["Ciao ", "Ehi ", "Buongiorno, "]],
  ["nl", "Misschien ", ["Hoi ", "Goedemorgen, "]],
  ["pl", "Może ", ["Hej ", "Hej, ", "Cześć ", "Dzień dobry, "]],
  ["pt", "Talvez ", ["Olá, ", "Oi ", "Bom dia, "]],
  ["id", "Mungkin ", ["Halo ", "Hai ", "Selamat pagi, "]],
  ["tr", "Belki ", ["Merhaba ", "Selam ", "İyi günler, "]],
  ["ru", "Может ", ["Привет, ", "Здравствуйте, ", "Добрый день, "]],
  ["ar", "ربما ", ["مرحبا ", "أهلاً، ", "السلام عليكم، "]],
  ["he", "אולי ", ["שלום ", "היי ", "בוקר טוב, "]],
  ["ko", "아마 ", ["안녕 ", "안녕하세요, "]],
  ["ja", "たぶん", ["こんにちは、", "こんにちは", "おはようございます。"]],
  ["zh", "也许", ["你好，", "你好", "早上好，"]],
  ["zh-Hant", "也許", ["嗨，", "哈囉，", "早安，"]],
  ["th", "บางที", ["สวัสดี ", "สวัสดีครับ", "สวัสดีค่ะ "]],
];
const greeted = greetings.flatMap(([, , phrases]) => phrases);
const answeredGreetings: typeof answered = [
  ...greeted.flatMap((phrase): [string, string][] => [
    ["Nora", `${phrase}Nora, ${question}`],
    ["Nora", `${phrase}OpenBot, ${question}`],
  ]),
  ["Jon", `Hej John ${question}`],
  ["Ola", `Ola, ${question}`],
  ["Ola", `Hej Ola, ${question}`],
  ["Ola", `Olá, Ola, ${question}`],
  ["Hallo", `Hallo, ${question}`],
  ...["，", "、", "：", "！", "،", "؟", "…"].flatMap((mark): [string, string][] => [
    ["Nora", `OpenBot${mark}${question}`],
    ["Nora", `Nora${mark}${question}`],
    ["Jon", `John${mark}${question}`],
  ]),
];
const near = (agent: string, names: string[]) =>
  names.map((name): [string, string] => [agent, `Hey ${name}, ${question}`]);
const ignored: readonly [agent: string, speech: string, participants?: string[]][] = [
  ["Jon", `Hey John, ${question}`, ["Jon", "John Smith"]],
  ["Jon", `Hey John's team, ${question}`],
  ["Jon", `John said that the budget is final.`],
  ["Jon", `We asked John, ${question}`],
  ["Jon", `Hey John-Paul, ${question}`],
  ...near("Jon", ["Jan", "Joan", "Jen"]),
  ...near("Mat", ["Max", "mate", "Matteo"]),
  ...near("Sara", ["Zara", "Sarai"]),
  ...near("Ana", ["Anne", "Andy"]),
  ...near("Mayko", ["Mike", "maybe", "Marko"]),
  ...near("Marc", ["Mary", "Marco"]),
  ...near("Laura", ["Lara", "Lauren"]),
  ["Sofia", `Hey Sophie, ${question}`],
  ["Erik", `Hey Erika, ${question}`],
  ["Lukas", `Hey Luke, ${question}`],
  ["Will", `Well, ${question}`],
  ["Ben", "Hey, been thinking about the budget."],
  ["Kaan", "Hey, can you share your screen?"],
  ["Al", `All, ${question}`],
  ["राम", `Hey रमा, ${question}`],
  ...greeted.map((phrase): [string, string] => ["Nora", `${phrase}Marta, ${question}`]),
  ...greeted.map((phrase): [string, string] => ["Nora", `${phrase}${question}`]),
  ...greetings.map(([, unknownWord]): [string, string] => ["Nora", `${unknownWord}OpenBot, ${question}`]),
  ["Nora", `Hejnał Nora, ${question}`],
  ["Nora", `Hallodri Nora, ${question}`],
  ["Jon", `Hej John, ${question}`, ["Jon", "John Smith"]],
];
const mentions: readonly [agent: string, message: string, answered: boolean][] = [
  ["Nora", `@Nora ${question}`, true],
  ["Nora", `@OpenBot，${question}`, true],
  ["Nora", `@Nora、${question}`, true],
  ["Nora", `@Noras ${question}`, false],
  ["Nora", "@Nora", false],
];

const hear = Effect.fn("MeetNameE2E.hear")(function* (
  agent: string,
  line: string,
  participants: string[] = [],
  source: "speech" | "chat" = "speech",
) {
  const posted: string[] = [];
  const finished = Deferred.makeUnsafe<void>();
  const replies = new MeetChatReplies({
    name: agent,
    clean: (text) => text,
    generate: () => Effect.succeed({ reply: "The budget is final." }),
    post: (text) => Effect.sync(() => void posted.push(text)),
    status: () => {},
    thinking: (active) => (active ? Effect.void : Deferred.succeed(finished, undefined)).pipe(Effect.asVoid),
  });
  replies.observeParticipants(participants);
  yield* source === "chat" ? replies.chat("Alex", line) : replies.hear(line, "Alex");
  yield* replies.hear("OpenBot, is this the control question?", "Sam");
  while (!posted.length || (yield* Deferred.poll(finished)) === undefined) yield* Effect.yieldNow;
  return posted.length;
});

const results = await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const rows = [];
      for (const [cases, expected] of [
        [answered, 2],
        [answeredGreetings, 2],
        [ignored, 1],
      ] as const)
        for (const [agent, speech, participants] of cases) {
          const posts = yield* hear(agent, speech, participants);
          rows.push({ agent, speech, participants, expected: expected === 2, answered: posts === 2, posts });
        }
      for (const [agent, speech, expected] of mentions) {
        const posts = yield* hear(agent, speech, [], "chat");
        rows.push({ agent, speech, participants: undefined, expected, answered: posts === 2, posts });
      }
      return rows;
    }),
  ),
);
const failures = results.filter((row) => row.answered !== row.expected);
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "report.json"), `${JSON.stringify({ failures, results }, null, 2)}\n`);
assert.deepEqual(failures, []);
process.stdout.write(`${results.length} names checked\n`);
