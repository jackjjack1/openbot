import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/site";

export const messages = {
  "error.site.absolutePath": "サイトのディレクトリには絶対パスを指定してください。",
  "error.site.rootSymlink": "ホストするサイトではシンボリックリンクを使用できません。",
  "error.site.notDirectory": "サイトのソースはディレクトリである必要があります。",
  "error.site.outsideWorkspace":
    "サイトはこのエージェントのワークスペースまたは OpenBot Shared の中にある必要があります。",
  "error.site.packageJsonInvalid": "サイトの package.json が無効です。",
  "error.site.astroServerOutput": "Astro では静的出力を使用する必要があります。",
  "error.site.astroAdapter": "Astro のサーバーアダプターと React 連携は使用できません。",
  "error.site.astroApiRoutes": "Astro の API ルートとサーバーアクションは使用できません。",
  "error.site.astroMiddleware": "Astro のミドルウェアとサーバーのソースは使用できません。",
  "error.site.astroNotBuilt": "先に Astro プロジェクトをビルドしてください。既存の dist/ ディレクトリが必要です。",
  "error.site.astroDistNotDirectory": "Astro の dist/ は実際のディレクトリである必要があります。",
  "error.site.astroDistOutside": "Astro の dist/ はプロジェクトのディレクトリ内にある必要があります。",
  "error.site.directoryOutsideRoot": "サイトのディレクトリはソースのルート内にある必要があります。",
  "error.site.siteTooLarge": "サイトが 2 MB の上限を超えています。",
  "error.site.missingIndex": "サイトのルートには index.html が必要です。",
  "error.site.symlink": "シンボリックリンクは使用できません: {name}",
  "error.site.unsupportedEntry": "対応していないサイトの項目です: {name}",
  "error.site.tooManyFiles": "サイトに含められるファイルは {limit} 個までです。",
  "error.site.hiddenFile": "隠しファイルは使用できません: {path}",
  "error.site.unsafePath": "このファイルパスは使用できません: {path}",
  "error.site.secretFile": "認証情報、秘密鍵、サーバーのソースは使用できません: {path}",
  "error.site.fileType": "この種類のファイルは使用できません: {path}",
  "error.site.fileOutsideRoot": "サイトのファイルはソースのルート内にある必要があります: {path}",
  "error.site.fileTooLarge": "1 MB の上限を超えるファイルがあります: {path}",
  "error.site.uploadReleased":
    "OpenBot がサイトの枠を解放しました。次の公開時には新たにアップロードを開始します。{reason}",
  "error.site.uploadUnconfirmed":
    "サイト一覧を確認してください。サイトがない場合は、OpenBot を再起動せず、公開を開始した環境で同じ公開処理の再開を試してください。未完了のアップロードは最大 {minutes} 分間、枠を使用することがあります。別の公開処理でそれより早く枠を再利用できる場合があります。{reason}",
  "error.site.hiddenUploadLimit":
    "未完了のアップロードが最大 {minutes} 分間、枠を使用しています。サイト一覧には表示されません。完了するには、同じファイルをもう一度公開してください。{reason}",
  "error.site.notListedHere":
    "このサーバーではこのサイトが見つかりません。別のサーバーや別の OpenBot アカウントのサイトか、期限切れまたは削除済みの可能性があります。公開元のサーバーのエージェントに依頼するか、新しいアドレスで新しいサイトを公開してください。",
  "error.site.serverLimit": {
    other:
      "このサーバーは有効なサイトの上限（{count} 件）に達しています。別のサイトを公開するには、サイトを削除するか、サイト数の多いプランのクラウドサーバーを使ってください。",
  },
  "error.site.sharedLimit":
    "プランのないアカウントのサーバーはアクティブなサイトを共有しており、すべて使用中です。ここでサイトを公開するには、これらのサーバーのいずれかでサイトを削除するか、ライセンスにユーザーを追加するか、より多くのサイトを含むプランのクラウドサーバーを使用してください。",
  "error.site.accountLimit":
    "アカウントのすべてのサーバーにあるアクティブなサイトが上限に達しています: {count}。別のサイトを公開するには、サイトを削除してください。",
  "error.site.unlinkedLimit": {
    other:
      "このコンピューターはサーバーではなく、そのアカウントは有効なサイトの上限（{count} 件）に達しています。別のサイトを公開するには、サイトを削除するか、サイト数の多いプランのクラウドサーバーを使ってください。",
  },
} as const satisfies PartialTranslation<typeof source>;
