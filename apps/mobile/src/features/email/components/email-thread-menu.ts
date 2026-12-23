import type { EmailOverview } from "@openbot/contracts/ipc";
import type { MobileTranslate } from "@openbot/i18n/mobile";
import type { EmailMailbox } from "@/features/email/model/email-mailbox-store";
import {
  type EmailListItem,
  folderTree,
  roleFolder,
  ruleOf,
  senderName,
  sortedTags,
} from "@/features/email/model/email-model";
import { openFolderName, openReply, openTagPage } from "@/features/email/model/email-routes";
import type { MenuAction } from "@/shared/components/menu-view";

export interface ThreadMenuContext {
  overview: EmailOverview | null;
  drafts: boolean;
  sender: string | null;
  t: MobileTranslate;
}

const INDENT = "\u2003";

function accountMenu(context: ThreadMenuContext, accountId: string) {
  const { overview, drafts } = context;
  const folders = folderTree(overview, accountId, drafts)
    .filter(({ folder }) => folder.selectable)
    .map(({ folder, depth }) => ({
      path: folder.path,
      title: `${INDENT.repeat(depth)}${folder.icon ? `${folder.icon} ` : ""}${folder.name}`,
      hasIcon: Boolean(folder.icon),
    }));
  const tags = sortedTags(overview);
  const inbox = inboxPath(overview, accountId);
  return {
    tags,
    inbox,
    key: JSON.stringify([folders, tags, inbox]),
    move: folderTargets(folders, context.t, "move"),
    rule: folderTargets(folders, context.t, "rule"),
  };
}

const menus = new WeakMap<ThreadMenuContext, Map<string, ReturnType<typeof accountMenu>>>();

function menuFor(context: ThreadMenuContext, accountId: string) {
  let accounts = menus.get(context);
  if (!accounts) {
    accounts = new Map();
    menus.set(context, accounts);
  }
  const cached = accounts.get(accountId);
  if (cached) return cached;
  const menu = accountMenu(context, accountId);
  accounts.set(accountId, menu);
  return menu;
}

export function sameThreadMenu(item: EmailListItem, previous: ThreadMenuContext, next: ThreadMenuContext): boolean {
  if (previous === next) return true;
  const { accountId, from } = item;
  return (
    previous.t === next.t &&
    previous.sender === next.sender &&
    menuFor(previous, accountId).key === menuFor(next, accountId).key &&
    ruleOf(previous.overview, accountId, from.address)?.folderPath ===
      ruleOf(next.overview, accountId, from.address)?.folderPath
  );
}

export function threadTags(item: EmailListItem, context: ThreadMenuContext) {
  return menuFor(context, item.accountId).tags.filter((tag) => item.tagIds.includes(tag.id));
}

function inboxPath(overview: EmailOverview | null, accountId: string): string | undefined {
  return overview ? roleFolder(overview, accountId, "inbox")?.path : undefined;
}

function folderTargets(
  folders: { path: string; title: string; hasIcon: boolean }[],
  t: MobileTranslate,
  prefix: "move" | "rule",
) {
  const targets: MenuAction[] = [
    {
      id: `${prefix}-inbox`,
      title: t("mobile.email.place.inbox"),
      image: "tray",
      state: "off",
      attributes: { disabled: false },
    },
  ];
  const indices = new Map<string | null, number>([[null, 0]]);
  for (const folder of folders) {
    indices.set(folder.path, targets.length);
    targets.push({
      id: `${prefix}:${folder.path}`,
      title: folder.title,
      ...(folder.hasIcon ? {} : { image: "folder" as const }),
      state: "off",
      attributes: { disabled: false },
    });
  }
  const create: MenuAction = {
    id: `${prefix}-new-group`,
    title: "",
    displayInline: true,
    subactions: [{ id: `${prefix}-new`, title: t("mobile.email.folders.new"), image: "folder.badge.plus" }],
  };
  return (selected: string | null): MenuAction[] => {
    const index = indices.get(selected);
    const subactions = targets.slice();
    if (index !== undefined) {
      const current = targets[index];
      if (current) subactions[index] = { ...current, state: "on", attributes: { disabled: true } };
    }
    return [{ id: `${prefix}-targets`, title: "", displayInline: true, subactions }, create];
  };
}

export function moveActions(item: EmailListItem, context: ThreadMenuContext): MenuAction[] {
  const menu = menuFor(context, item.accountId);
  return menu.move(menu.inbox === item.folderPath ? null : item.folderPath);
}

export function senderActions(item: EmailListItem, context: ThreadMenuContext): MenuAction[] {
  const menu = menuFor(context, item.accountId);
  const path = ruleOf(context.overview, item.accountId, item.from.address)?.folderPath ?? null;
  return menu.rule(menu.inbox === path ? null : path);
}

export function tagActions(item: EmailListItem, context: ThreadMenuContext): MenuAction[] {
  const { tags } = menuFor(context, item.accountId);
  const items: MenuAction[] = [];
  if (tags.length > 0)
    items.push({
      id: "tag-list",
      title: "",
      displayInline: true,
      subactions: tags.map(
        (tag): MenuAction => ({
          id: `tag:${tag.id}`,
          title: tag.name,
          state: item.tagIds.includes(tag.id) ? "on" : "off",
        }),
      ),
    });
  items.push({
    id: "tag-new-group",
    title: "",
    displayInline: true,
    subactions: [{ id: "tag-new", title: context.t("mobile.email.tags.new"), image: "plus" }],
  });
  return items;
}

export function threadMenuActions(
  item: EmailListItem,
  context: ThreadMenuContext,
  { archive = true }: { archive?: boolean } = {},
): MenuAction[] {
  const { t } = context;
  const name = senderName(item.from);
  const onlySender = context.sender === item.from.address.toLowerCase();
  return [
    {
      id: "flags",
      title: "",
      displayInline: true,
      subactions: [
        item.unread
          ? { id: "read", title: t("mobile.email.action.markRead"), image: "envelope.open" }
          : { id: "unread", title: t("mobile.email.action.markUnread"), image: "envelope.badge" },
        item.starred
          ? { id: "unstar", title: t("mobile.email.action.unstar"), image: "star.slash" }
          : { id: "star", title: t("mobile.email.action.star"), image: "star" },
      ],
    },
    {
      id: "organize",
      title: "",
      displayInline: true,
      subactions: [
        {
          id: "move-menu",
          title: t("mobile.email.action.moveTo"),
          image: "folder",
          subactions: moveActions(item, context),
        },
        { id: "tag-menu", title: t("mobile.email.tags.title"), image: "tag", subactions: tagActions(item, context) },
        {
          id: "rule-menu",
          title: t("mobile.email.action.allFrom", { name }),
          image: "person.2",
          subactions: senderActions(item, context),
        },
        onlySender
          ? { id: "anyone", title: t("mobile.email.action.allSenders"), image: "person.2" }
          : { id: "only", title: t("mobile.email.action.onlyFrom", { name }), image: "scope" },
      ],
    },
    ...(archive
      ? [
          {
            id: "archive-group",
            title: "",
            displayInline: true,
            subactions: [{ id: "archive", title: t("mobile.email.action.archive"), image: "archivebox" as const }],
          },
        ]
      : []),
  ];
}

export function runThreadAction(
  id: string,
  item: EmailListItem,
  { mailbox, serverId }: { mailbox: EmailMailbox; serverId: string },
): void {
  const overview = mailbox.store.getState().overview;
  const after = (prefix: string) => id.slice(prefix.length);
  if (id === "read" || id === "unread") mailbox.setFlags(item.key, { seen: id === "read" });
  else if (id === "star" || id === "unstar") mailbox.setFlags(item.key, { flagged: id === "star" });
  else if (id === "archive") mailbox.archive(item.key);
  else if (id === "only") mailbox.setSender(item.from.address);
  else if (id === "anyone") mailbox.setSender(null);
  else if (id === "reply" || id === "replyAll") openReply(serverId, item, id === "replyAll");
  else if (id === "move-inbox") {
    const inbox = inboxPath(overview, item.accountId);
    if (inbox !== undefined) mailbox.move(item.key, inbox);
  } else if (id === "move-new") openFolderName(serverId, { accountId: item.accountId, key: item.key });
  else if (id.startsWith("move:")) mailbox.move(item.key, after("move:"));
  else if (id === "rule-inbox") mailbox.fileSender(item.accountId, item.from.address, null);
  else if (id === "rule-new") openFolderName(serverId, { accountId: item.accountId, key: item.key, sender: true });
  else if (id.startsWith("rule:")) mailbox.fileSender(item.accountId, item.from.address, after("rule:"));
  else if (id === "tag-new") openTagPage(serverId, { key: item.key });
  else if (id.startsWith("tag:")) {
    const tagId = after("tag:");
    mailbox.setTag(item.key, tagId, !item.tagIds.includes(tagId));
  }
}
