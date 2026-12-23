import type { EmailAccount, EmailFolder, EmailOverview, EmailTag } from "@openbot/contracts/ipc";
import type { MobileTranslate } from "@openbot/i18n/mobile";
import { Alert } from "react-native";
import type { EmailMailbox } from "@/features/email/model/email-mailbox-store";
import {
  type EmailFolderEntry,
  folderDeletable,
  folderTree,
  movedTo,
  sortedTags,
  TAG_COLORS,
} from "@/features/email/model/email-model";
import {
  openAccountPage,
  openConnect,
  openFolderIcon,
  openFolderName,
  openSignatures,
  openTagPage,
  openTemplates,
} from "@/features/email/model/email-routes";
import type { MenuAction } from "@/shared/components/menu-view";
import { currentText } from "@/shared/lib/text";

export interface MailboxMenuContext {
  overview: EmailOverview | null;
  drafts: boolean;
  canManage: boolean;
  canConnect: boolean;
  canOrder: boolean;
  templates: boolean;
  t: MobileTranslate;
}

function group(id: string, subactions: MenuAction[]): MenuAction[] {
  return subactions.length > 0 ? [{ id, title: "", displayInline: true, subactions }] : [];
}

function folderSiblings(overview: EmailOverview | null, entry: EmailFolderEntry, drafts: boolean): string[] {
  return folderTree(overview, entry.folder.accountId, drafts)
    .filter((candidate) => candidate.parent === entry.parent)
    .map((candidate) => candidate.folder.path);
}

function moveItems(index: number, total: number, t: MobileTranslate): MenuAction[] {
  return [
    {
      id: "up",
      title: t("mobile.email.side.moveUp"),
      image: "arrow.up",
      attributes: { disabled: index <= 0 },
    },
    {
      id: "down",
      title: t("mobile.email.side.moveDown"),
      image: "arrow.down",
      attributes: { disabled: index < 0 || index >= total - 1 },
    },
  ];
}

export function folderMenuActions(entry: EmailFolderEntry, context: MailboxMenuContext): MenuAction[] {
  const { t, overview } = context;
  const folder = entry.folder;
  const siblings = folderSiblings(overview, entry, context.drafts);
  return [
    ...group("edit", [
      { id: "new-inside", title: t("mobile.email.folders.newInside"), image: "folder.badge.plus" },
      { id: "rename", title: t("mobile.email.action.rename"), image: "pencil" },
      { id: "icon", title: t("mobile.email.folders.icon"), image: "face.smiling" },
      {
        id: "read",
        title: t("mobile.email.action.markAllRead"),
        image: "checkmark.circle",
        attributes: { disabled: folder.unread === 0 },
      },
    ]),
    ...group(
      "order",
      context.canManage && context.canOrder ? moveItems(siblings.indexOf(folder.path), siblings.length, t) : [],
    ),
    ...group(
      "delete",
      folderDeletable(overview, folder, context.drafts)
        ? [
            {
              id: "delete",
              title: t("mobile.email.folders.delete"),
              image: "trash",
              attributes: { destructive: true },
            },
          ]
        : [],
    ),
  ];
}

export function runFolderAction(
  id: string,
  entry: EmailFolderEntry,
  { mailbox, serverId, context }: { mailbox: EmailMailbox; serverId: string; context: MailboxMenuContext },
): void {
  const folder = entry.folder;
  if (id === "new-inside") openFolderName(serverId, { accountId: folder.accountId, parentPath: folder.path });
  else if (id === "rename") openFolderName(serverId, { accountId: folder.accountId, path: folder.path });
  else if (id === "icon") openFolderIcon(serverId, folder.accountId, folder.path);
  else if (id === "read") mailbox.markFolderRead(folder.accountId, folder.path);
  else if (id === "up" || id === "down") {
    const overview = mailbox.store.getState().overview;
    const siblings = folderSiblings(overview, entry, context.drafts);
    const index = siblings.indexOf(folder.path) + (id === "up" ? -1 : 1);
    if (index < 0 || index >= siblings.length) return;
    const next = movedTo(siblings, folder.path, index);
    const groupPaths = new Set(siblings);
    let position = 0;
    const paths = folderTree(overview, folder.accountId, context.drafts).map((candidate) =>
      groupPaths.has(candidate.folder.path) ? (next[position++] ?? candidate.folder.path) : candidate.folder.path,
    );
    mailbox.reorderFolders(folder.accountId, paths);
  } else if (id === "delete") confirmDeleteFolder(mailbox, folder);
}

function confirmDeleteFolder(mailbox: EmailMailbox, folder: EmailFolder): void {
  const { t } = currentText();
  Alert.alert(t("mobile.email.folders.deleteTitle", { name: folder.name }), t("mobile.email.folders.deleteBody"), [
    { text: t("common.cancel"), style: "cancel" },
    {
      text: t("mobile.email.folders.delete"),
      style: "destructive",
      onPress: () => mailbox.deleteFolder(folder.accountId, folder.path),
    },
  ]);
}

export function tagMenuActions(tag: EmailTag, context: MailboxMenuContext): MenuAction[] {
  const { t, overview } = context;
  const ids = sortedTags(overview).map((entry) => entry.id);
  return [
    ...group("edit", [
      { id: "rename", title: t("mobile.email.action.rename"), image: "pencil" },
      {
        id: "color",
        title: t("mobile.email.tags.color"),
        image: "paintpalette",
        subactions: TAG_COLORS.map(
          (color): MenuAction => ({
            id: `color:${color.hue}`,
            title: t(color.name),
            state: tag.hue === color.hue ? "on" : "off",
          }),
        ),
      },
    ]),
    ...group("order", context.canManage && context.canOrder ? moveItems(ids.indexOf(tag.id), ids.length, t) : []),
    ...group("delete", [
      { id: "delete", title: t("mobile.email.tags.delete"), image: "trash", attributes: { destructive: true } },
    ]),
  ];
}

export function runTagAction(
  id: string,
  tag: EmailTag,
  { mailbox, serverId }: { mailbox: EmailMailbox; serverId: string },
): void {
  if (id === "rename") openTagPage(serverId, { tagId: tag.id });
  else if (id.startsWith("color:")) void mailbox.updateTag(tag.id, { hue: Number(id.slice("color:".length)) });
  else if (id === "up" || id === "down") {
    const ids = sortedTags(mailbox.store.getState().overview).map((entry) => entry.id);
    const index = ids.indexOf(tag.id) + (id === "up" ? -1 : 1);
    if (index < 0 || index >= ids.length) return;
    mailbox.reorderTags(movedTo(ids, tag.id, index));
  } else if (id === "delete") {
    const { t } = currentText();
    Alert.alert(t("mobile.email.tags.deleteTitle", { name: tag.name }), t("mobile.email.tags.deleteBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("mobile.email.tags.delete"), style: "destructive", onPress: () => mailbox.deleteTag(tag.id) },
    ]);
  }
}

export function accountMenuActions(account: EmailAccount, context: MailboxMenuContext): MenuAction[] {
  const { t } = context;
  return [
    ...group("folders", [
      { id: `new-folder:${account.id}`, title: t("mobile.email.folders.new"), image: "folder.badge.plus" },
    ]),
    ...group(
      "manage",
      context.canManage
        ? [
            { id: `account-rename:${account.id}`, title: t("mobile.email.account.rename"), image: "pencil" },
            { id: `account-aliases:${account.id}`, title: t("mobile.email.account.aliases"), image: "at" },
          ]
        : [],
    ),
    ...group(
      "remove",
      context.canManage
        ? [
            {
              id: `account-remove:${account.id}`,
              title: t("mobile.email.account.remove"),
              image: "trash",
              attributes: { destructive: true },
            },
          ]
        : [],
    ),
  ];
}

export function sheetMenuActions(editing: boolean, context: MailboxMenuContext): MenuAction[] {
  const { t, overview } = context;
  const accounts = overview?.accounts ?? [];
  const newFolder: MenuAction[] =
    accounts.length === 1 && accounts[0]
      ? [{ id: `new-folder:${accounts[0].id}`, title: t("mobile.email.folders.new"), image: "folder.badge.plus" }]
      : accounts.length > 1
        ? [
            {
              id: "new-folder",
              title: t("mobile.email.folders.new"),
              image: "folder.badge.plus",
              subactions: accounts.map(
                (account): MenuAction => ({ id: `new-folder:${account.id}`, title: account.name || account.address }),
              ),
            },
          ]
        : [];
  return [
    ...group("edit", [
      {
        id: "edit",
        title: editing ? t("mobile.email.mailboxes.done") : t("mobile.email.mailboxes.edit"),
        image: editing ? "checkmark.circle" : "pencil",
      },
    ]),
    ...group("create", [...newFolder, { id: "new-tag", title: t("mobile.email.tags.new"), image: "plus" }]),
    ...group(
      "accounts",
      context.canManage
        ? accounts.map(
            (account): MenuAction => ({
              id: `account-menu:${account.id}`,
              title: account.name || account.address,
              subactions: accountMenuActions(account, context),
            }),
          )
        : [],
    ),
    ...group("writing", [
      ...(context.templates
        ? [
            { id: "templates", title: t("mobile.email.templates"), image: "paintpalette" as const },
            { id: "signatures", title: t("mobile.email.signatures"), image: "signature" as const },
          ]
        : []),
      ...(context.canConnect
        ? [{ id: "connect", title: t("mobile.email.connect.title"), image: "plus" as const }]
        : []),
    ]),
  ];
}

export function runMailboxesAction(
  id: string,
  { mailbox, serverId }: { mailbox: EmailMailbox; serverId: string },
): void {
  if (id === "edit") mailbox.setEditing(!mailbox.store.getState().editing);
  else if (id.startsWith("new-folder:")) openFolderName(serverId, { accountId: id.slice("new-folder:".length) });
  else if (id === "new-tag") openTagPage(serverId);
  else if (id === "connect") openConnect(serverId);
  else if (id === "templates") openTemplates(serverId);
  else if (id === "signatures") openSignatures(serverId);
  else {
    const prefix = ["account-rename:", "account-aliases:", "account-remove:"].find((entry) => id.startsWith(entry));
    if (prefix) openAccountPage(serverId, id.slice(prefix.length));
  }
}
