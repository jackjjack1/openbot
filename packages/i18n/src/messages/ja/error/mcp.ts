import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "公開 HTTPS アドレスの準備ができていません。1 分後にもう一度お試しください。",
  "error.mcp.linkOwner":
    "サーバーをリンクできません。両方のサーバーが同じ所有者アカウントで公開されているか確認してください。",
  "error.mcp.linkCheckFailed": "OpenBot はサーバーのアカウントを確認できませんでした。後でもう一度お試しください。",
  "error.mcp.linkCallNotSent":
    "このサーバーがリンク先のサーバーに接続できなかったため、呼び出しは実行されませんでした。もう一度試しても安全です。問題が続く場合は、相手のサーバーがオンラインで、「Server links」でまだリンクされていることを確認してください。",
  "error.mcp.linkCallUnconfirmed":
    "リンク先のサーバーからの応答が届きませんでした。操作は完了している可能性があります。先に結果を確認してください。実行されていない場合は、同じ requestId で呼び出しを繰り返してください。",
  "error.mcp.linkCallUnlinked":
    "相手のサーバーがこのサーバーとリンクされなくなったため、呼び出しは実行されませんでした。「Server links」でリンクをもう一度オンにできます。",
  "error.mcp.linkDataTooLarge":
    "リクエストまたはその応答が、サーバー間のリンクには大きすぎます。1 回の呼び出しで送信または読み取るデータを減らしてください。変更を行う呼び出しの場合は、先に結果を確認してください。",
  "error.mcp.redirectByName": "このアドレスには名前でアクセスできません。",
  "error.mcp.redirectNotSignIn": "このアドレスはサインインの一部ではありません。",
  "error.mcp.redirectRefused": "サインインが拒否されました。OpenBot に戻って、もう一度お試しください。",
  "error.mcp.redirectNoSignIn":
    "このサインインは有効ではなくなりました。OpenBot に戻って、もう一度サインインを開始してください。",
  "error.mcp.redirectNotWaiting":
    "このコンピューターの OpenBot は、このサインインを待っていません。OpenBot の Web アプリ、スマートフォンのアプリ、または別のコンピューターで開始した場合は、アドレスバーからこのページの完全なアドレスをコピーし、そちらのサインイン画面に貼り付けてください。このコンピューターで開始した場合は、OpenBot に戻って、もう一度サインインを開始してください。",
  "error.mcp.redirectSignedIn": "OpenBot にサインインしました。このウィンドウは閉じてもかまいません。",
  "error.mcp.redirectNotSaved": "サインインは完了しませんでした。OpenBot に戻って理由を確認してください。",
  "error.mcp.signInFileUnreadable": "MCP のサインインファイルを読み取れません。",
  "error.mcp.signInFileTooLarge": "MCP のサインインファイルが大きすぎます。",
  "error.mcp.unsupported": "このサーバーは MCP サーバーに対応していません。",
  "error.mcp.signInOnHost": "MCP サーバーへのサインインは、ホストコンピューターの OpenBot でのみ行えます。",
  "error.mcp.signInPageOnServer":
    "このサインインページはサーバー上でのみ開きます。サーバーのオーナーまたは管理者にサインインを依頼してください。",
  "error.mcp.signInPageOnServerSwitch":
    "このサインインページはサーバー上でのみ開きます。このサーバーに切り替えてから、もう一度「サインイン」を選んでください。",
  "error.mcp.signInAppUnsupported":
    "このサーバーはサインインアプリに対応していません。ホストの OpenBot をアップデートしてください。",
  "error.mcp.redirectRelayed": "OpenBot がサインインをサーバーに送信しました。このウィンドウは閉じてかまいません。",
  "error.mcp.relayEnded": "このサインインは終了しました。もう一度開始してください。",
  "error.mcp.signInLinkNotReady": "サインインページはまだ開いていません。少し待ってからもう一度お試しください。",
  "error.mcp.relayNoState":
    "サーバーのサインインページは戻り先アドレスを保護していないため、OpenBot はこのコンピューターでは開きません。",
  "error.mcp.relayAddressInvalid":
    "これはこのサインインの最後のアドレスではありません。ブラウザーからアドレス全体をコピーしてください。",
} as const satisfies PartialTranslation<typeof source>;
