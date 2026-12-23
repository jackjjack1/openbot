import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot は接続できませんでした。もう一度お試しください。",
  "mobile.link.invite.signInTitle": "サインインしてこのサーバーに参加",
  "mobile.link.invite.signInDescription":
    "コンピューターの OpenBot に表示される QR コードをスキャンしてください。その後、招待を確認できます。",
  "mobile.link.invite.cancel": "招待をキャンセル",
  "mobile.link.pairing.title": "このスマートフォンを接続",
  "mobile.link.pairing.alreadySignedIn":
    "すでにサインインしています。別のアカウントを接続する前に、設定でサインアウトしてください。",
  "mobile.link.pairing.description": "この Mobile Connect リンクをデスクトップから要求した場合にのみ続行してください。",
  "mobile.link.pairing.accountService":
    "このリンクは OpenBot のアカウントサービスではなく、{origin} のアカウントサービスに接続します。",
  "mobile.link.pairing.connect": "接続",
  "mobile.link.plugin.title": "プラグインのページを開く",
  "mobile.link.plugin.description": "このプラグインを OpenBot の Web サイトで表示します。",
  "mobile.link.plugin.openFailed": "プラグインのページを開けませんでした。",
  "mobile.link.plugin.view": "プラグインを表示",
  "mobile.link.email.title": "このメールはコンピューターで開いてください",
  "mobile.link.email.description":
    "メールページはコンピューターの OpenBot にあります。ブラウザーで開くこともできます。",
  "mobile.link.email.browser": "ブラウザーで開く",
  "mobile.link.email.openFailed": "ブラウザーでメールを開けませんでした。",
  "mobile.link.unavailable.title": "リンクを使用できません",
  "mobile.link.unavailable.description": "このリンクは無効か、利用できなくなったか、モバイルでサポートされていません。",
  "mobile.link.unavailable.home": "ホームへ",
  "mobile.link.template.signInTitle": "サインインしてこのエージェントを追加",
  "mobile.link.template.signInDescription":
    "コンピューターの OpenBot に表示される QR コードをスキャンしてください。その後、追加する前にエージェントを確認できます。",
  "mobile.link.template.loading": "エージェントを読み込み中…",
  "mobile.link.template.creator": "作成者: {name}",
  "mobile.link.template.section.instructions": "指示",
  "mobile.link.template.section.skills": "スキル",
  "mobile.link.template.section.noSkills": "スキルはありません。",
  "mobile.link.template.section.routines": "ルーティン",
  "mobile.link.template.section.noRoutines": "ルーティンはありません。",
  "mobile.link.template.skill.local": "ローカルスキル (SKILL.md のみ)",
  "mobile.link.template.skill.marketplace": "マーケットプレイスのスキル、バージョン {version}",
  "mobile.link.template.server.title": "追加先のサーバー",
  "mobile.link.template.server.footer": "オーナーまたは管理者であるサーバーのみが表示されます。",
  "mobile.link.template.server.updateRequired":
    "共有エージェントを追加するには、このサーバーの OpenBot を更新してください。",
  "mobile.link.template.server.none":
    "共有エージェントを追加するには、サーバーのオーナーまたは管理者である必要があります。",
  "mobile.link.template.install.action": "エージェントを追加",
  "mobile.link.template.install.pending": "追加中…",
  "mobile.link.template.install.failed": "エージェントを追加できませんでした。",
  "mobile.link.template.notFound.title": "エージェントが見つかりません",
  "mobile.link.template.notFound.description": "この共有エージェントは存在しないか、作成者が公開を取り消しました。",
  "mobile.link.template.error.title": "エージェントを読み込めませんでした",
  "mobile.link.template.error.loadFailed": "共有エージェントを読み込めませんでした。もう一度お試しください。",
  "mobile.link.template.error.unsupported":
    "このサーバーは共有エージェントを追加できません。サーバーを実行しているコンピューターの OpenBot を更新してください。",
  "mobile.link.mcpInstall.signInTitle": "この MCP サーバーを追加するにはサインイン",
  "mobile.link.mcpInstall.signInDescription":
    "コンピューターの OpenBot で QR コードをスキャンしてください。その後、追加する前に MCP サーバーを確認できます。",
  "mobile.link.mcpInstall.description": "外部リンクが MCP サーバー {name}（{url}）の追加を求めています。",
  "mobile.link.mcpInstall.notSaved":
    "詳細を確認して次のページで「追加」をタップするまで、OpenBot は何も保存しません。このリンクを信頼できる場合だけ続けてください。",
  "mobile.link.mcpInstall.server.title": "追加先のサーバー",
  "mobile.link.mcpInstall.server.footer": "MCP サーバーを管理できるサーバーだけが表示されます。",
  "mobile.link.mcpInstall.server.none":
    "どのサーバーにも MCP サーバーを追加できません。オーナーか管理者に依頼するか、サーバーの OpenBot を更新してください。",
  "mobile.link.mcpInstall.refused.title": "この MCP サーバーは追加できません",
  "mobile.link.mcpInstall.refused.config": "このリンクは壊れているか、OpenBot が読めない形式です。",
  "mobile.link.mcpInstall.refused.name": "このリンクには有効なサーバー名がありません。",
  "mobile.link.mcpInstall.refused.stdio":
    "このリンクはコマンドの実行を求めています。リンクから追加できるのはリモート（HTTP）MCP サーバーだけです。コマンドはサーバー設定で手動で追加してください。",
  "mobile.link.mcpInstall.refused.transport":
    "このリンクは SSE トランスポートを使っています。リンクから追加できるのは Streamable HTTP の MCP サーバーだけです。",
  "mobile.link.mcpInstall.refused.credentials":
    "このリンクにはヘッダーや環境変数の値（キーなど）が含まれています。OpenBot はリンクからそれらを受け取りません。サーバーを手動で追加してください。",
  "mobile.link.mcpInstall.refused.url": "このリンクには有効な http または https のサーバーアドレスがありません。",
} as const satisfies PartialTranslation<typeof source>;
