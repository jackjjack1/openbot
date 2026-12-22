import type { McpConnectFlow } from "@openbot/contracts/mcp-connect-flows";
import { type AppTextKey, type AppTranslate, translateFor } from "@openbot/i18n";
import type {
  MarketplacePluginDetail,
  MarketplacePluginServer,
} from "@openbot/ui/features/settings/marketplace-plugins";

type ListingText = {
  slug: string;
  tagline: AppTextKey;
  description: AppTextKey;
  app: AppTextKey;
  prompts: readonly AppTextKey[];
};

const listings: readonly ListingText[] = [
  {
    slug: "t3-code",
    tagline: "marketplace.plugin.t3Code.tagline",
    description: "marketplace.plugin.t3Code.description",
    app: "marketplace.plugin.t3Code.app",
    prompts: [
      "marketplace.plugin.t3Code.prompt.launch",
      "marketplace.plugin.t3Code.prompt.wait",
      "marketplace.plugin.t3Code.prompt.list",
    ],
  },
  {
    slug: "outlook-mail",
    tagline: "marketplace.plugin.outlookMail.tagline",
    description: "marketplace.plugin.outlookMail.description",
    app: "marketplace.plugin.outlookMail.app",
    prompts: [
      "marketplace.plugin.outlookMail.prompt.unread",
      "marketplace.plugin.outlookMail.prompt.search",
      "marketplace.plugin.outlookMail.prompt.draft",
    ],
  },
  {
    slug: "outlook-calendar",
    tagline: "marketplace.plugin.outlookCalendar.tagline",
    description: "marketplace.plugin.outlookCalendar.description",
    app: "marketplace.plugin.outlookCalendar.app",
    prompts: [
      "marketplace.plugin.outlookCalendar.prompt.today",
      "marketplace.plugin.outlookCalendar.prompt.schedule",
      "marketplace.plugin.outlookCalendar.prompt.invites",
    ],
  },
  {
    slug: "aave",
    tagline: "marketplace.plugin.aave.tagline",
    description: "marketplace.plugin.aave.description",
    app: "marketplace.plugin.aave.app",
    prompts: [
      "marketplace.plugin.aave.prompt.stablecoinYield",
      "marketplace.plugin.aave.prompt.usdcRates",
      "marketplace.plugin.aave.prompt.healthFactor",
    ],
  },
  {
    slug: "canva",
    tagline: "marketplace.plugin.canva.tagline",
    description: "marketplace.plugin.canva.description",
    app: "marketplace.plugin.canva.app",
    prompts: [
      "marketplace.plugin.canva.prompt.recentDesign",
      "marketplace.plugin.canva.prompt.socialResize",
      "marketplace.plugin.canva.prompt.deckFromNotes",
    ],
  },
  {
    slug: "linear",
    tagline: "marketplace.plugin.linear.tagline",
    description: "marketplace.plugin.linear.description",
    app: "marketplace.plugin.linear.app",
    prompts: [
      "marketplace.plugin.linear.prompt.myWeek",
      "marketplace.plugin.linear.prompt.backlog",
      "marketplace.plugin.linear.prompt.newIssue",
    ],
  },
  {
    slug: "notion",
    tagline: "marketplace.plugin.notion.tagline",
    description: "marketplace.plugin.notion.description",
    app: "marketplace.plugin.notion.app",
    prompts: [
      "marketplace.plugin.notion.prompt.findSpec",
      "marketplace.plugin.notion.prompt.meetingNotes",
      "marketplace.plugin.notion.prompt.updateDoc",
    ],
  },
  {
    slug: "cobrain",
    tagline: "marketplace.plugin.cobrain.tagline",
    description: "marketplace.plugin.cobrain.description",
    app: "marketplace.plugin.cobrain.app",
    prompts: [
      "marketplace.plugin.cobrain.prompt.startSession",
      "marketplace.plugin.cobrain.prompt.searchDecision",
      "marketplace.plugin.cobrain.prompt.saveNote",
    ],
  },
  {
    slug: "honcho",
    tagline: "marketplace.plugin.honcho.tagline",
    description: "marketplace.plugin.honcho.description",
    app: "marketplace.plugin.honcho.app",
    prompts: [
      "marketplace.plugin.honcho.prompt.recall",
      "marketplace.plugin.honcho.prompt.save",
      "marketplace.plugin.honcho.prompt.preferences",
    ],
  },
  {
    slug: "hindsight",
    tagline: "marketplace.plugin.hindsight.tagline",
    description: "marketplace.plugin.hindsight.description",
    app: "marketplace.plugin.hindsight.app",
    prompts: [
      "marketplace.plugin.hindsight.prompt.recall",
      "marketplace.plugin.hindsight.prompt.retain",
      "marketplace.plugin.hindsight.prompt.reflect",
    ],
  },
  {
    slug: "figma",
    tagline: "marketplace.plugin.figma.tagline",
    description: "marketplace.plugin.figma.description",
    app: "marketplace.plugin.figma.app",
    prompts: [
      "marketplace.plugin.figma.prompt.handoff",
      "marketplace.plugin.figma.prompt.audit",
      "marketplace.plugin.figma.prompt.assets",
    ],
  },
  {
    slug: "paper",
    tagline: "marketplace.plugin.paper.tagline",
    description: "marketplace.plugin.paper.description",
    app: "marketplace.plugin.paper.app",
    prompts: [
      "marketplace.plugin.paper.prompt.implement",
      "marketplace.plugin.paper.prompt.codeToDesign",
      "marketplace.plugin.paper.prompt.tokens",
    ],
  },
  {
    slug: "paper-cloud",
    tagline: "marketplace.plugin.paperCloud.tagline",
    description: "marketplace.plugin.paperCloud.description",
    app: "marketplace.plugin.paperCloud.app",
    prompts: ["marketplace.plugin.paper.prompt.codeToDesign", "marketplace.plugin.paperCloud.prompt.tokens"],
  },
  {
    slug: "higgsfield",
    tagline: "marketplace.plugin.higgsfield.tagline",
    description: "marketplace.plugin.higgsfield.description",
    app: "marketplace.plugin.higgsfield.app",
    prompts: [
      "marketplace.plugin.higgsfield.prompt.credits",
      "marketplace.plugin.higgsfield.prompt.productShot",
      "marketplace.plugin.higgsfield.prompt.clip",
    ],
  },
  {
    slug: "sunra",
    tagline: "marketplace.plugin.sunra.tagline",
    description: "marketplace.plugin.sunra.description",
    app: "marketplace.plugin.sunra.app",
    prompts: [
      "marketplace.plugin.sunra.prompt.balance",
      "marketplace.plugin.sunra.prompt.poster",
      "marketplace.plugin.sunra.prompt.clip",
    ],
  },
  {
    slug: "elevenlabs",
    tagline: "marketplace.plugin.elevenlabs.tagline",
    description: "marketplace.plugin.elevenlabs.description",
    app: "marketplace.plugin.elevenlabs.app",
    prompts: [
      "marketplace.plugin.elevenlabs.prompt.speech",
      "marketplace.plugin.elevenlabs.prompt.agents",
      "marketplace.plugin.elevenlabs.prompt.conversations",
    ],
  },
  {
    slug: "apple-apps",
    tagline: "marketplace.plugin.appleApps.tagline",
    description: "marketplace.plugin.appleApps.description",
    app: "marketplace.plugin.appleApps.app",
    prompts: [
      "marketplace.plugin.appleApps.prompt.unread",
      "marketplace.plugin.appleApps.prompt.today",
      "marketplace.plugin.appleApps.prompt.schedule",
    ],
  },
  {
    slug: "sentry",
    tagline: "marketplace.plugin.sentry.tagline",
    description: "marketplace.plugin.sentry.description",
    app: "marketplace.plugin.sentry.app",
    prompts: [
      "marketplace.plugin.sentry.prompt.newErrors",
      "marketplace.plugin.sentry.prompt.topCrash",
      "marketplace.plugin.sentry.prompt.releaseHealth",
    ],
  },
  {
    slug: "gitlab",
    tagline: "marketplace.plugin.gitlab.tagline",
    description: "marketplace.plugin.gitlab.description",
    app: "marketplace.plugin.gitlab.app",
    prompts: [
      "marketplace.plugin.gitlab.prompt.reviewQueue",
      "marketplace.plugin.gitlab.prompt.failedPipeline",
      "marketplace.plugin.gitlab.prompt.newIssue",
    ],
  },
  {
    slug: "vercel",
    tagline: "marketplace.plugin.vercel.tagline",
    description: "marketplace.plugin.vercel.description",
    app: "marketplace.plugin.vercel.app",
    prompts: [
      "marketplace.plugin.vercel.prompt.failedBuild",
      "marketplace.plugin.vercel.prompt.recentDeployments",
      "marketplace.plugin.vercel.prompt.runtimeErrors",
    ],
  },
  {
    slug: "cloudflare",
    tagline: "marketplace.plugin.cloudflare.tagline",
    description: "marketplace.plugin.cloudflare.description",
    app: "marketplace.plugin.cloudflare.app",
    prompts: [
      "marketplace.plugin.cloudflare.prompt.workers",
      "marketplace.plugin.cloudflare.prompt.errors",
      "marketplace.plugin.cloudflare.prompt.dns",
    ],
  },
  {
    slug: "supabase",
    tagline: "marketplace.plugin.supabase.tagline",
    description: "marketplace.plugin.supabase.description",
    app: "marketplace.plugin.supabase.app",
    prompts: [
      "marketplace.plugin.supabase.prompt.projects",
      "marketplace.plugin.supabase.prompt.tables",
      "marketplace.plugin.supabase.prompt.errors",
    ],
  },
  {
    slug: "context7",
    tagline: "marketplace.plugin.context7.tagline",
    description: "marketplace.plugin.context7.description",
    app: "marketplace.plugin.context7.app",
    prompts: [
      "marketplace.plugin.context7.prompt.apiCheck",
      "marketplace.plugin.context7.prompt.migrate",
      "marketplace.plugin.context7.prompt.example",
    ],
  },
  {
    slug: "stripe",
    tagline: "marketplace.plugin.stripe.tagline",
    description: "marketplace.plugin.stripe.description",
    app: "marketplace.plugin.stripe.app",
    prompts: [
      "marketplace.plugin.stripe.prompt.payment",
      "marketplace.plugin.stripe.prompt.customer",
      "marketplace.plugin.stripe.prompt.link",
    ],
  },
  {
    slug: "revenuecat",
    tagline: "marketplace.plugin.revenuecat.tagline",
    description: "marketplace.plugin.revenuecat.description",
    app: "marketplace.plugin.revenuecat.app",
    prompts: [
      "marketplace.plugin.revenuecat.prompt.offerings",
      "marketplace.plugin.revenuecat.prompt.revenue",
      "marketplace.plugin.revenuecat.prompt.customer",
    ],
  },
  {
    slug: "posthog",
    tagline: "marketplace.plugin.posthog.tagline",
    description: "marketplace.plugin.posthog.description",
    app: "marketplace.plugin.posthog.app",
    prompts: [
      "marketplace.plugin.posthog.prompt.funnel",
      "marketplace.plugin.posthog.prompt.flag",
      "marketplace.plugin.posthog.prompt.release",
    ],
  },
  {
    slug: "airtable",
    tagline: "marketplace.plugin.airtable.tagline",
    description: "marketplace.plugin.airtable.description",
    app: "marketplace.plugin.airtable.app",
    prompts: [
      "marketplace.plugin.airtable.prompt.bases",
      "marketplace.plugin.airtable.prompt.records",
      "marketplace.plugin.airtable.prompt.update",
    ],
  },
  {
    slug: "firecrawl",
    tagline: "marketplace.plugin.firecrawl.tagline",
    description: "marketplace.plugin.firecrawl.description",
    app: "marketplace.plugin.firecrawl.app",
    prompts: [
      "marketplace.plugin.firecrawl.prompt.scrape",
      "marketplace.plugin.firecrawl.prompt.research",
      "marketplace.plugin.firecrawl.prompt.monitor",
    ],
  },
  {
    slug: "brave-search",
    tagline: "marketplace.plugin.braveSearch.tagline",
    description: "marketplace.plugin.braveSearch.description",
    app: "marketplace.plugin.braveSearch.app",
    prompts: [
      "marketplace.plugin.braveSearch.prompt.search",
      "marketplace.plugin.braveSearch.prompt.news",
      "marketplace.plugin.braveSearch.prompt.compare",
    ],
  },
  {
    slug: "obsidian",
    tagline: "marketplace.plugin.obsidian.tagline",
    description: "marketplace.plugin.obsidian.description",
    app: "marketplace.plugin.obsidian.app",
    prompts: [
      "marketplace.plugin.obsidian.prompt.recall",
      "marketplace.plugin.obsidian.prompt.save",
      "marketplace.plugin.obsidian.prompt.log",
    ],
  },
  {
    slug: "resend",
    tagline: "marketplace.plugin.resend.tagline",
    description: "marketplace.plugin.resend.description",
    app: "marketplace.plugin.resend.app",
    prompts: [
      "marketplace.plugin.resend.prompt.send",
      "marketplace.plugin.resend.prompt.status",
      "marketplace.plugin.resend.prompt.template",
    ],
  },
  {
    slug: "omnisend",
    tagline: "marketplace.plugin.omnisend.tagline",
    description: "marketplace.plugin.omnisend.description",
    app: "marketplace.plugin.omnisend.app",
    prompts: [
      "marketplace.plugin.omnisend.prompt.lastCampaign",
      "marketplace.plugin.omnisend.prompt.segment",
      "marketplace.plugin.omnisend.prompt.draftCampaign",
    ],
  },
  {
    slug: "postiz",
    tagline: "marketplace.plugin.postiz.tagline",
    description: "marketplace.plugin.postiz.description",
    app: "marketplace.plugin.postiz.app",
    prompts: [
      "marketplace.plugin.postiz.prompt.channels",
      "marketplace.plugin.postiz.prompt.week",
      "marketplace.plugin.postiz.prompt.draft",
    ],
  },
  {
    slug: "trypost",
    tagline: "marketplace.plugin.trypost.tagline",
    description: "marketplace.plugin.trypost.description",
    app: "marketplace.plugin.trypost.app",
    prompts: [
      "marketplace.plugin.trypost.prompt.week",
      "marketplace.plugin.trypost.prompt.draft",
      "marketplace.plugin.trypost.prompt.analytics",
    ],
  },
  {
    slug: "composio",
    tagline: "marketplace.plugin.composio.tagline",
    description: "marketplace.plugin.composio.description",
    app: "marketplace.plugin.composio.app",
    prompts: [
      "marketplace.plugin.composio.prompt.inbox",
      "marketplace.plugin.composio.prompt.handoff",
      "marketplace.plugin.composio.prompt.apps",
    ],
  },
  {
    slug: "neon",
    tagline: "marketplace.plugin.neon.tagline",
    description: "marketplace.plugin.neon.description",
    app: "marketplace.plugin.neon.app",
    prompts: [
      "marketplace.plugin.neon.prompt.projects",
      "marketplace.plugin.neon.prompt.slowQueries",
      "marketplace.plugin.neon.prompt.migration",
    ],
  },
  {
    slug: "prisma",
    tagline: "marketplace.plugin.prisma.tagline",
    description: "marketplace.plugin.prisma.description",
    app: "marketplace.plugin.prisma.app",
    prompts: [
      "marketplace.plugin.prisma.prompt.databases",
      "marketplace.plugin.prisma.prompt.backups",
      "marketplace.plugin.prisma.prompt.logs",
    ],
  },
  {
    slug: "netlify",
    tagline: "marketplace.plugin.netlify.tagline",
    description: "marketplace.plugin.netlify.description",
    app: "marketplace.plugin.netlify.app",
    prompts: [
      "marketplace.plugin.netlify.prompt.latestDeploy",
      "marketplace.plugin.netlify.prompt.errors",
      "marketplace.plugin.netlify.prompt.deploy",
    ],
  },
  {
    slug: "railway",
    tagline: "marketplace.plugin.railway.tagline",
    description: "marketplace.plugin.railway.description",
    app: "marketplace.plugin.railway.app",
    prompts: [
      "marketplace.plugin.railway.prompt.projects",
      "marketplace.plugin.railway.prompt.crash",
      "marketplace.plugin.railway.prompt.redeploy",
    ],
  },
  {
    slug: "render",
    tagline: "marketplace.plugin.render.tagline",
    description: "marketplace.plugin.render.description",
    app: "marketplace.plugin.render.app",
    prompts: [
      "marketplace.plugin.render.prompt.services",
      "marketplace.plugin.render.prompt.logs",
      "marketplace.plugin.render.prompt.deploy",
    ],
  },
  {
    slug: "atlassian",
    tagline: "marketplace.plugin.atlassian.tagline",
    description: "marketplace.plugin.atlassian.description",
    app: "marketplace.plugin.atlassian.app",
    prompts: [
      "marketplace.plugin.atlassian.prompt.assigned",
      "marketplace.plugin.atlassian.prompt.releasePage",
      "marketplace.plugin.atlassian.prompt.newItem",
    ],
  },
  {
    slug: "todoist",
    tagline: "marketplace.plugin.todoist.tagline",
    description: "marketplace.plugin.todoist.description",
    app: "marketplace.plugin.todoist.app",
    prompts: [
      "marketplace.plugin.todoist.prompt.today",
      "marketplace.plugin.todoist.prompt.capture",
      "marketplace.plugin.todoist.prompt.overdue",
    ],
  },
  {
    slug: "ticktick",
    tagline: "marketplace.plugin.ticktick.tagline",
    description: "marketplace.plugin.ticktick.description",
    app: "marketplace.plugin.ticktick.app",
    prompts: [
      "marketplace.plugin.ticktick.prompt.today",
      "marketplace.plugin.ticktick.prompt.capture",
      "marketplace.plugin.ticktick.prompt.week",
    ],
  },
  {
    slug: "trello",
    tagline: "marketplace.plugin.trello.tagline",
    description: "marketplace.plugin.trello.description",
    app: "marketplace.plugin.trello.app",
    prompts: [
      "marketplace.plugin.trello.prompt.myCards",
      "marketplace.plugin.trello.prompt.board",
      "marketplace.plugin.trello.prompt.newCards",
    ],
  },
  {
    slug: "gmail",
    tagline: "marketplace.plugin.gmail.tagline",
    description: "marketplace.plugin.gmail.description",
    app: "marketplace.plugin.gmail.app",
    prompts: [
      "marketplace.plugin.gmail.prompt.unread",
      "marketplace.plugin.gmail.prompt.thread",
      "marketplace.plugin.gmail.prompt.draft",
    ],
  },
  {
    slug: "google-drive",
    tagline: "marketplace.plugin.googleDrive.tagline",
    description: "marketplace.plugin.googleDrive.description",
    app: "marketplace.plugin.googleDrive.app",
    prompts: [
      "marketplace.plugin.googleDrive.prompt.find",
      "marketplace.plugin.googleDrive.prompt.recent",
      "marketplace.plugin.googleDrive.prompt.access",
    ],
  },
  {
    slug: "google-docs",
    tagline: "marketplace.plugin.googleDocs.tagline",
    description: "marketplace.plugin.googleDocs.description",
    app: "marketplace.plugin.googleDocs.app",
    prompts: [
      "marketplace.plugin.googleDocs.prompt.summarize",
      "marketplace.plugin.googleDocs.prompt.edit",
      "marketplace.plugin.googleDocs.prompt.review",
    ],
  },
  {
    slug: "google-sheets",
    tagline: "marketplace.plugin.googleSheets.tagline",
    description: "marketplace.plugin.googleSheets.description",
    app: "marketplace.plugin.googleSheets.app",
    prompts: [
      "marketplace.plugin.googleSheets.prompt.summarize",
      "marketplace.plugin.googleSheets.prompt.addRows",
      "marketplace.plugin.googleSheets.prompt.formula",
    ],
  },
  {
    slug: "google-slides",
    tagline: "marketplace.plugin.googleSlides.tagline",
    description: "marketplace.plugin.googleSlides.description",
    app: "marketplace.plugin.googleSlides.app",
    prompts: [
      "marketplace.plugin.googleSlides.prompt.summary",
      "marketplace.plugin.googleSlides.prompt.agenda",
      "marketplace.plugin.googleSlides.prompt.typos",
    ],
  },
  {
    slug: "google-calendar",
    tagline: "marketplace.plugin.googleCalendar.tagline",
    description: "marketplace.plugin.googleCalendar.description",
    app: "marketplace.plugin.googleCalendar.app",
    prompts: [
      "marketplace.plugin.googleCalendar.prompt.today",
      "marketplace.plugin.googleCalendar.prompt.week",
      "marketplace.plugin.googleCalendar.prompt.freeTime",
    ],
  },
  {
    slug: "clickup",
    tagline: "marketplace.plugin.clickup.tagline",
    description: "marketplace.plugin.clickup.description",
    app: "marketplace.plugin.clickup.app",
    prompts: [
      "marketplace.plugin.clickup.prompt.findTasks",
      "marketplace.plugin.clickup.prompt.createTask",
      "marketplace.plugin.clickup.prompt.summarizeDoc",
    ],
  },
  {
    slug: "coinbase",
    tagline: "marketplace.plugin.coinbase.tagline",
    description: "marketplace.plugin.coinbase.description",
    app: "marketplace.plugin.coinbase.app",
    prompts: [
      "marketplace.plugin.coinbase.prompt.balances",
      "marketplace.plugin.coinbase.prompt.price",
      "marketplace.plugin.coinbase.prompt.previewOrder",
    ],
  },
  {
    slug: "robinhood",
    tagline: "marketplace.plugin.robinhood.tagline",
    description: "marketplace.plugin.robinhood.description",
    app: "marketplace.plugin.robinhood.app",
    prompts: [
      "marketplace.plugin.robinhood.prompt.positions",
      "marketplace.plugin.robinhood.prompt.watchlist",
      "marketplace.plugin.robinhood.prompt.agenticCash",
    ],
  },
  {
    slug: "huggingface",
    tagline: "marketplace.plugin.huggingface.tagline",
    description: "marketplace.plugin.huggingface.description",
    app: "marketplace.plugin.huggingface.app",
    prompts: [
      "marketplace.plugin.huggingface.prompt.models",
      "marketplace.plugin.huggingface.prompt.papers",
      "marketplace.plugin.huggingface.prompt.dataset",
    ],
  },
];

function promptId(key: AppTextKey): string {
  const name = key.slice(key.lastIndexOf(".") + 1);
  return `prompt-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

const bySlug = new Map(
  listings.map(({ slug, tagline, description, app, prompts }) => [
    slug,
    { tagline, description, app, prompts: new Map(prompts.map((key) => [promptId(key), key])) },
  ]),
);

const AUTH_TEXT: Readonly<Record<string, AppTextKey>> = {
  "API key": "marketplace.auth.apiKey",
  "Personal API key": "marketplace.auth.personalApiKey",
  "Get a key": "mcp.connect.getKey",
  "Create a key": "marketplace.auth.createKey",
  "Use the Composio Connect key that starts with ck_. Find it in your Composio account, in Settings > Sessions & API Key. A project key that starts with ak_ does not work here, because it needs its own session address.":
    "marketplace.plugin.composio.hint.apiKey",
  "In the RevenueCat dashboard, open API keys in your project and create a secret API key. A read-only key is enough to view data.":
    "marketplace.plugin.revenuecat.hint.apiKey",
  "In Obsidian, open Settings > Local REST API and copy the API key.": "marketplace.plugin.obsidian.hint.apiKey",
  "Create a key at app.honcho.dev.": "marketplace.plugin.honcho.hint.apiKey",
  "Create a key on the Connect page of Hindsight Cloud.": "marketplace.plugin.hindsight.hint.apiKey",
  "In Omnisend, open Store settings > API keys and create a key.": "marketplace.plugin.omnisend.hint.apiKey",
};

const source = translateFor("en");

function translated(t: AppTranslate, value: string, key?: AppTextKey) {
  if (key === undefined || source(key) !== value) return value;
  return t(key);
}

function authText(t: AppTranslate, text: string) {
  return translated(t, text, Object.hasOwn(AUTH_TEXT, text) ? AUTH_TEXT[text] : undefined);
}

function localizedFlow(flow: McpConnectFlow, t: AppTranslate): McpConnectFlow {
  const label = authText(t, flow.label);
  if (flow.kind === "link") return { ...flow, label };
  const docs = flow.docsLabel === undefined ? {} : { docsLabel: authText(t, flow.docsLabel) };
  if (flow.kind === "local") return { ...flow, label, ...docs };
  return {
    ...flow,
    label,
    ...docs,
    fields: flow.fields.map((field) => ({
      ...field,
      label: authText(t, field.label),
      ...(field.hint === undefined ? {} : { hint: authText(t, field.hint) }),
    })),
  };
}

function localizedServer(server: MarketplacePluginServer, t: AppTranslate): MarketplacePluginServer {
  return server.auth ? { ...server, auth: server.auth.map((flow) => localizedFlow(flow, t)) } : server;
}

export function localizedPlugin(plugin: MarketplacePluginDetail, t: AppTranslate): MarketplacePluginDetail {
  const labels = bySlug.get(plugin.slug);
  const apps = plugin.apps.map((app) => {
    const key = app.id === `app-${plugin.slug}-mcp` ? labels?.app : undefined;
    const description = translated(t, app.description, key);
    return { ...app, description, server: localizedServer(app.server, t) };
  });
  const prompts = plugin.prompts.map((item) => {
    const key = labels?.prompts.get(item.id);
    return { ...item, text: translated(t, item.text, key) };
  });
  return {
    ...plugin,
    apps,
    prompts,
    description: translated(t, plugin.description, labels?.description),
    tagline: translated(t, plugin.tagline, labels?.tagline),
  };
}
