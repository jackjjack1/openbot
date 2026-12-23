import { router } from "expo-router";
import type { EmailListItem } from "./email-model";
import { refsParam } from "./email-model";

export function openMailboxes(serverId: string): void {
  router.push({ pathname: "/email-mailboxes", params: { serverId } });
}

export function openThreadPage(serverId: string, item: EmailListItem): void {
  router.push({ pathname: "/server-email/thread", params: { serverId, accountId: item.accountId, key: item.key } });
}

export function openNewEmail(serverId: string): void {
  router.push({ pathname: "/email-compose", params: { serverId, mode: "new" } });
}

export function openDraft(serverId: string, item: EmailListItem): void {
  router.push({
    pathname: "/email-compose",
    params: { serverId, mode: "draft", accountId: item.accountId, refs: refsParam(item.refs) },
  });
}

export function openReply(serverId: string, item: EmailListItem, all: boolean): void {
  router.push({
    pathname: "/email-compose",
    params: { serverId, mode: all ? "replyAll" : "reply", accountId: item.accountId, refs: refsParam(item.refs) },
  });
}

export function openConnect(serverId: string): void {
  router.push({ pathname: "/email-mailboxes/connect", params: { serverId } });
}

export function openFolderName(
  serverId: string,
  target: { accountId: string; parentPath?: string | null; path?: string; key?: string; sender?: boolean },
): void {
  router.push({
    pathname: "/email-mailboxes/folder-name",
    params: {
      serverId,
      accountId: target.accountId,
      ...(target.parentPath ? { parentPath: target.parentPath } : {}),
      ...(target.path ? { path: target.path } : {}),
      ...(target.key ? { key: target.key } : {}),
      ...(target.sender ? { sender: "1" } : {}),
    },
  });
}

export function openFolderIcon(serverId: string, accountId: string, path: string): void {
  router.push({ pathname: "/email-mailboxes/folder-icon", params: { serverId, accountId, path } });
}

export function openTagPage(serverId: string, target: { tagId?: string; key?: string } = {}): void {
  router.push({
    pathname: "/email-mailboxes/tag",
    params: {
      serverId,
      ...(target.tagId ? { tagId: target.tagId } : {}),
      ...(target.key ? { key: target.key } : {}),
    },
  });
}

export function openSenders(serverId: string, accountId: string, path: string): void {
  router.push({ pathname: "/email-mailboxes/senders", params: { serverId, accountId, path } });
}

export function openAccountPage(serverId: string, accountId: string): void {
  router.push({ pathname: "/email-mailboxes/account", params: { serverId, accountId } });
}

export function openTemplates(serverId: string): void {
  router.push({ pathname: "/email-mailboxes/templates", params: { serverId } });
}

export function openSignatures(serverId: string): void {
  router.push({ pathname: "/email-mailboxes/signatures", params: { serverId } });
}

export function openSenderFilter(serverId: string): void {
  router.push({ pathname: "/email-mailboxes/from", params: { serverId } });
}
