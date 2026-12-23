import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "公共 HTTPS 地址尚未就绪。请在一分钟后重试。",
  "error.mcp.linkOwner": "无法关联这两台服务器。请检查两台服务器是否都已发布到同一个所有者账号。",
  "error.mcp.linkCheckFailed": "OpenBot 无法验证服务器账号。请稍后重试。",
  "error.mcp.linkCallNotSent":
    "调用未执行，因为此服务器无法连接到已关联的服务器。可以安全地重试。如果问题持续，请检查另一台服务器是否在线，以及在“Server links”中是否仍处于关联状态。",
  "error.mcp.linkCallUnconfirmed":
    "未收到已关联服务器的回复。操作可能已完成。请先检查结果。如果未执行，请使用相同的 requestId 重复调用。",
  "error.mcp.linkCallUnlinked":
    "调用未执行，因为另一台服务器已不再与此服务器关联。可以在“Server links”中重新开启关联。",
  "error.mcp.linkDataTooLarge":
    "请求或其回复过大，超出服务器关联的限制。请在一次调用中发送或读取更少的数据。如果该调用会进行更改，请先检查结果。",
  "error.mcp.redirectByName": "无法通过名称访问此地址。",
  "error.mcp.redirectNotSignIn": "此地址不属于任何登录流程。",
  "error.mcp.redirectRefused": "登录被拒绝。请回到 OpenBot 后重试。",
  "error.mcp.redirectNoSignIn": "此登录已失效。请返回 OpenBot，重新开始登录。",
  "error.mcp.redirectNotWaiting":
    "这台电脑上的 OpenBot 没有在等待此登录。如果你是在 OpenBot 网页版、手机应用或另一台电脑上开始的，请从地址栏复制此页面的完整地址，并粘贴到那里的登录窗口中。如果你是在这台电脑上开始的，请返回 OpenBot，重新开始登录。",
  "error.mcp.redirectSignedIn": "OpenBot 已登录。你可以关闭此窗口。",
  "error.mcp.redirectNotSaved": "登录未完成。请返回 OpenBot 查看原因。",
  "error.mcp.signInFileUnreadable": "无法读取 MCP 登录文件。",
  "error.mcp.signInFileTooLarge": "MCP 登录文件太大。",
  "error.mcp.unsupported": "此服务器不支持 MCP 服务器。",
  "error.mcp.signInOnHost": "MCP 服务器的登录只能在主机电脑上的 OpenBot 中进行。",
  "error.mcp.signInPageOnServer": "此登录页面只在服务器上打开。请让服务器的所有者或管理员登录。",
  "error.mcp.signInPageOnServerSwitch": "此登录页面只在服务器上打开。请切换到该服务器，然后再次选择“登录”。",
  "error.mcp.signInAppUnsupported": "该服务器不支持登录应用。请在主机上更新 OpenBot。",
  "error.mcp.redirectRelayed": "OpenBot 已把登录信息发送给服务器。你可以关闭此窗口。",
  "error.mcp.relayEnded": "此次登录已结束。请重新开始。",
  "error.mcp.signInLinkNotReady": "登录页面尚未打开。请稍后再试。",
  "error.mcp.relayNoState": "该服务器的登录页面没有保护其返回地址，因此 OpenBot 不会在这台电脑上打开它。",
  "error.mcp.relayAddressInvalid": "这不是此次登录结束时的地址。请从浏览器中复制完整地址。",
} as const satisfies PartialTranslation<typeof source>;
