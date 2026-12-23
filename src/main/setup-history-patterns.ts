import {
  SETUP_HISTORY_LIMIT,
  SETUP_HISTORY_ROLES,
  SETUP_HISTORY_TOOLS,
  type SetupHistoryMatch,
  type SetupHistoryRole,
  type SetupHistorySummary,
  type SetupHistoryTool,
} from "@openbot/contracts/ipc";

const activity = {
  debug:
    /\b(debug\w*|bugs?|regressions?|crash\w*|exceptions?|errors?|stack trace|broken|fails?|failing|fix\w*|troubleshoot\w*|napraw\w*|b[łl][aąe]d\w*|arregla\w*|corrig\w*|fehler\w*|erreur\w*|errore|fout\w*|hata)\b|исправ|ошиб|调试|修复|修復|バグ|エラー|버그|오류|خطأ|إصلاح|תקלה|ข้อผิดพลาด/iu,
  build:
    /\b(implement\w*|refactor\w*|code|coding|programming|sdk|apis?|endpoints?|backend|database|migration\w*|algorithms?|programowa\w*|zbuduj|dodaj|codigo|codice|developp\w*|datenbank|entwick\w*|yazilim)\b|реализ|программ|код(?!\p{L})|代码|代碼|实现|実装|開発|개발|코드|برمج|קוד|โค้ด/iu,
  review:
    /\b(review\w*|pull requests?|prs?|diffs?|audit\w*|security review|sprawd[źz]|przegl[aą]d\w*|revis\w*|revue|verifi\w*|pruf\w*|controll\w*|incele\w*)\b|ревью|проверь|审查|審查|レビュー|검토|리뷰|مراجع|סקיר|ตรวจทาน/iu,
  test: /\b(tests?|testing|tester|specs?|coverage|e2e|assertions?|fixtures?|qa|testow\w*|testy|pruebas?|testes?|testen)\b|тест|测试|測試|テスト|테스트|اختبار|בדיק|ทดสอบ/iu,
  design:
    /\b(ui|ux|design\w*|screens?|components?|layouts?|interfaces?|animation\w*|typography|spacing|contrast|accessibility|responsive|frontend|front end|mockups?|prototyp\w*|wygl[aą]d|ekran\w*|projektuj|animac\w*|disen\w*|ecran|gestaltung|tasarim\w*)\b|дизайн|интерфейс|设计|界面|設計|デザイン|디자인|화면|تصميم|עיצוב|ออกแบบ/iu,
  ship: /\b(deploy\w*|releases?|rollouts?|ci|cd pipeline|devops|shipping|ship|production|infrastructure|pipelines?|wdro[żz]\w*|wydani\w*|despleg\w*|deploi\w*|bereitstell\w*|rilasc\w*)\b|релиз|депло|部署|发布|發佈|リリース|배포|نشر|פריס|ปรับใช้/iu,
  data: /\b(data|datasets?|analysis|analy[sz]\w*|analytics|metrics?|charts?|reports?|tables?|graphs?|csv|spreadsheets?|formulas?|dashboard\w*|queries|query|wykres\w*|danych|analiz\w*|raport\w*|datos|dados|donnees|daten|dati|veri)\b|данны|график|数据|數據|分析|グラフ|데이터|분석|بيانات|נתונ|วิเคราะ/iu,
  automate:
    /\b(automat\w*|webhooks?|scripts?|cron|workflows?|integrat\w*|recurring|scheduled?|integrac\w*|cykliczn\w*|otoma\w*)\b|автомат|скрипт|自动|自動|자동|أتمت|אוטומ|อัตโนมัติ/iu,
  research:
    /\b(research\w*|sources?|compare\w*|comparis\w*|monitor\w*|news|evidence|trends?|competitors?|benchmarks?|alternatives?|por[oó]wn\w*|zrod[łl]\w*|wyszuk\w*|recherch\w*|investig\w*|pesquis\w*|ricerc\w*|vergleich\w*|onderzoek\w*|arastir\w*)\b|исслед|сравн|研究|比较|調査|比較|조사|비교|بحث|مقارن|מחקר|השוו|วิจัย|เปรียบเทียบ/iu,
  write:
    /\b(writ\w*|rewrit\w*|draft\w*|edit\w*|proofread\w*|articles?|blog\w*|documents?|documentation|docs|readme|copywriting|napisz|redag\w*|popraw\w*|tekst\w*|redac\w*|escrib\w*|ecri\w*|schreib\w*|scriv\w*|escrev\w*|schrij\w*|metin)\b|напиш|статью|撰写|文案|文章|執筆|작성|글쓰기|اكتب|صياغ|כתיב|เขียน/iu,
  inbox:
    /\b(inbox|e ?mails?|messages?|reply|replies|correspondence|follow up|klient\w*|wiadom\w*|odpis\w*|poczt\w*|correos?|courriel\w*|nachricht\w*|posta|bericht\w*|eposta)\b|письм|почт|邮件|郵件|返信|メール|메일|답장|بريد|رسائ|מייל|דואר|อีเมล/iu,
  plan: /\b(plans?|planning|prioriti\w*|roadmaps?|meetings?|minutes|agendas?|deadlines?|checklists?|milestones?|tasks?|sprints?|planow\w*|spotkan\w*|zadan\w*|reunion\w*|reuniao|aufgaben|taches|riunione|toplanti)\b|план|встреч|计划|計劃|会議|計画|회의|계획|اجتماع|خطة|תכנו|פגיש|แผน|ประชุม/iu,
  language:
    /\b(translat\w*|localiz\w*|localis\w*|i18n|l10n|translations?|przet[łl]umacz\w*|t[łl]umacz\w*|tradu\w*|ubersetz\w*|vertal\w*|cevir\w*)\b|перев[ое]|翻译|翻譯|翻訳|번역|ترجم|תרגו|แปล/iu,
  marketing:
    /\b(marketing|campaigns?|seo|advertis\w*|ads?|landing page|launch\w*|social media|posts?|newsletters?|audience|sales|kampani\w*|sprzedaz\w*|werbung|campagn\w*|campan\w*|publicidad|reklam\w*)\b|реклам|маркетинг|营销|行銷|广告|広告|마케팅|광고|تسويق|שיווק|การตลาด/iu,
} satisfies Record<SetupHistoryRole, RegExp>;

const aliases: Partial<Record<SetupHistoryTool, RegExp>> = {
  "React Native": /\breact[ -]?native\b/iu,
  "Next.js": /\bnext\.?js\b/iu,
  "Node.js": /\bnode\.?js\b/iu,
  SolidJS: /\bsolid\.?js\b/iu,
  PostgreSQL: /\bpostgres(?:ql)?\b/iu,
  Teams: /\b(?:MS|Microsoft) Teams\b|\bTeams\b/u,
  Go: /\bgolang\b|\bGo (?:code|package|module|program|service|routine|server)s?\b/iu,
  Linear: /\bLinear\b/u,
  Bun: /\bbun (?:run|test|install|add)\b|\bBun\b/u,
};

const toolPatterns = SETUP_HISTORY_TOOLS.map((tool) => ({
  tool,
  pattern: aliases[tool] ?? new RegExp(`\\b${tool}\\b`, "iu"),
}));

const primaryTools: Partial<Record<SetupHistoryRole, readonly SetupHistoryTool[]>> = {
  build: [
    "React",
    "React Native",
    "TypeScript",
    "JavaScript",
    "Next.js",
    "Vue",
    "SolidJS",
    "Swift",
    "Kotlin",
    "Flutter",
    "iOS",
    "Android",
    "Python",
    "Rust",
    "Go",
    "Java",
    "Ruby",
    "Node.js",
    "Bun",
    "GraphQL",
  ],
  design: ["CSS", "HTML", "Tailwind", "Figma", "Framer", "SwiftUI"],
  data: ["SQL", "PostgreSQL", "SQLite", "Supabase", "Excel", "Google Sheets", "Power BI"],
  test: ["Playwright", "Jest", "Vitest"],
  ship: ["AWS", "Cloudflare", "GitLab", "GitHub", "Kubernetes", "Docker"],
  automate: ["Zapier", "n8n"],
  plan: ["Jira", "Linear", "Notion", "PowerPoint"],
  write: ["WordPress", "Google Docs"],
  inbox: ["Slack", "Teams", "Gmail", "Outlook"],
  marketing: ["LinkedIn", "YouTube", "Instagram", "TikTok", "Google Ads", "HubSpot", "Salesforce", "Shopify"],
};

function toolsIn(text: string) {
  const context = text.replace(/\breact(?:ing)? to\b/giu, "");
  const found = toolPatterns.filter(({ pattern }) => pattern.test(context)).map(({ tool }) => tool);
  return found.includes("React Native") ? found.filter((tool) => tool !== "React") : found;
}

function rolesIn(text: string, tools: readonly SetupHistoryTool[]) {
  const task = text.replace(/\bGoogle Docs\b/giu, "");
  const inferred = SETUP_HISTORY_ROLES.filter((role) => primaryTools[role]?.some((tool) => tools.includes(tool)));
  const direct = SETUP_HISTORY_ROLES.filter((role) => activity[role].test(task));
  const context = new Set([...direct, ...inferred]);
  const technical =
    context.has("build") ||
    context.has("test") ||
    context.has("ship") ||
    /\b(bugs?|crash\w*|errors?|diffs?|pull requests?|prs?|regressions?)\b/iu.test(task);
  const officeTask =
    context.has("write") ||
    context.has("inbox") ||
    context.has("language") ||
    context.has("marketing") ||
    context.has("plan") ||
    context.has("data");
  const matched = officeTask && !technical ? direct.filter((role) => role !== "review" && role !== "debug") : direct;
  if (matched.length > 1) {
    const specific = matched.filter((role) => role !== "build" && role !== "write");
    if (specific.length) return specific;
  }
  if (matched.length) return matched;
  return inferred;
}

export function setupHistorySummary(prompts: readonly string[]): SetupHistorySummary {
  const ranked = new Map<SetupHistoryRole, { count: number; score: number; tools: Map<SetupHistoryTool, number> }>();
  const seen = new Set<string>();
  for (const prompt of prompts) {
    const text = prompt
      .normalize("NFKD")
      .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
      .normalize("NFC")
      .replace(/ı/gu, "i")
      .replace(/[-_]+/gu, " ")
      .trim();
    if (!text || text.startsWith("/") || text.startsWith("<") || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    const tools = toolsIn(text);
    const roles = rolesIn(text, tools);
    const weight = (1 + (SETUP_HISTORY_LIMIT - seen.size) / SETUP_HISTORY_LIMIT) / Math.max(1, roles.length);
    for (const role of roles) {
      const match = ranked.get(role) ?? { count: 0, score: 0, tools: new Map<SetupHistoryTool, number>() };
      match.count += 1;
      match.score += weight;
      for (const tool of tools) match.tools.set(tool, (match.tools.get(tool) ?? 0) + weight);
      ranked.set(role, match);
    }
    if (seen.size >= SETUP_HISTORY_LIMIT) break;
  }
  const matches = [...ranked]
    .sort(([, a], [, b]) => b.score - a.score)
    .slice(0, 3)
    .map(
      ([role, entry]): SetupHistoryMatch => ({
        role,
        count: entry.count,
        tools: [...entry.tools]
          .sort(([, a], [, b]) => b - a)
          .slice(0, 2)
          .map(([tool]) => tool),
      }),
    );
  return { requests: seen.size, matches };
}
