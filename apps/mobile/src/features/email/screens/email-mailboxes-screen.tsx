import type { EmailAccount, EmailSyncStatus } from "@openbot/contracts/ipc";
import { Stack, useLocalSearchParams, useNavigation } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useUniwind } from "uniwind";
import { EmailMenuButton } from "@/features/email/components/email-bottom-bar";
import {
  accountMenuActions,
  folderMenuActions,
  type MailboxMenuContext,
  runFolderAction,
  runMailboxesAction,
  runTagAction,
  sheetMenuActions,
  tagMenuActions,
} from "@/features/email/components/email-mailbox-menus";
import { FolderGlyph, HueDot, SenderPicture } from "@/features/email/components/email-marks";
import { EmailStatusNote } from "@/features/email/components/email-status-note";
import { canConnectAccount } from "@/features/email/hooks/use-email-access";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { useSenderPictures } from "@/features/email/hooks/use-sender-pictures";
import {
  draftCount,
  EMAIL_PLACE_NAMES,
  EMAIL_SYSTEM_PLACES,
  type EmailFolderEntry,
  type EmailPlace,
  type EmailSystemPlace,
  folderTree,
  inboxUnread,
  placeSources,
  type SenderPictures,
  samePlace,
  sortedTags,
} from "@/features/email/model/email-model";
import { openConnect, openFolderName } from "@/features/email/model/email-routes";
import { SettingsContent, SettingsSection } from "@/features/settings/components/settings-content";
import { type MenuAction, type MenuComponentRef, MenuView } from "@/shared/components/menu-view";
import { toolbarMenuItems } from "@/shared/components/toolbar-menu-items";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid, longPressDelay } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { MIRROR_IN_RTL } from "@/shared/lib/text-direction";
import { typeScale } from "@/shared/lib/type-scale";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FilePen,
  FolderPlus,
  Inbox,
  Mail,
  MailOpen,
  type OpenBotIcon,
  Send,
  Star,
} from "@/shared/ui/icons";

const DEPTH_INDENT = 20;
const ACCOUNT_PICTURE_SIZE = 32;

const PLACE_ICONS: Record<EmailSystemPlace, OpenBotIcon> = {
  inbox: Inbox,
  unread: MailOpen,
  starred: Star,
  drafts: FilePen,
  sent: Send,
  archive: Archive,
};

function folderKey(accountId: string, path: string): string {
  return `${accountId}\u001f${path}`;
}

function RowMoreButton({
  label,
  actions,
  onAction,
}: {
  label: string;
  actions: MenuAction[];
  onAction: (id: string) => void;
}) {
  const { theme } = useUniwind();
  const foreground = String(useThemeColor("foreground"));
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      actions={actions}
      onPressAction={(event) => {
        void haptics.selection();
        onAction(event.nativeEvent.event);
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        className="size-8 items-center justify-center rounded-full bg-control"
      >
        <Ellipsis size={16} color={foreground} />
      </View>
    </MenuView>
  );
}

function MailboxRow({
  leading,
  label,
  count,
  current,
  depth,
  disclosure,
  menu,
  editing = false,
  accent = false,
  onPress,
}: {
  leading: ReactNode;
  label: string;
  count?: number;
  current?: boolean;
  depth?: number;
  disclosure?: { expanded: boolean; shown: boolean; label: string; onToggle: () => void };
  menu?: { actions: MenuAction[]; label: string; onAction: (id: string) => void };
  editing?: boolean;
  accent?: boolean;
  onPress: () => void;
}) {
  const { theme } = useUniwind();
  const { format } = useText();
  const [accentColor, muted] = useThemeColor(["accent", "muted"]);
  const menuRef = useRef<MenuComponentRef | null>(null);
  const [width, setWidth] = useState<number>();
  const row = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${format.number(count)}` : label}
      accessibilityState={current === undefined ? undefined : { selected: current }}
      accessibilityActions={menu?.actions.flatMap((action) =>
        (action.subactions ?? [action])
          .filter((entry) => !entry.subactions && !entry.attributes?.disabled && entry.id)
          .map((entry) => ({ name: entry.id ?? "", label: entry.title })),
      )}
      onAccessibilityAction={menu ? (event) => menu.onAction(event.nativeEvent.actionName) : undefined}
      className="min-h-12 flex-row items-center gap-3 py-3 pr-4"
      style={({ pressed }) => ({
        width,
        paddingLeft: 16 + (depth ?? 0) * DEPTH_INDENT,
        opacity: pressed ? 0.6 : 1,
      })}
      onPress={() => {
        void haptics.impact("soft");
        onPress();
      }}
      delayLongPress={longPressDelay}
      onLongPress={
        menu
          ? () => {
              void haptics.longPress();
              if (isAndroid) menuRef.current?.show();
            }
          : undefined
      }
    >
      {disclosure ? (
        disclosure.shown ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={disclosure.label}
            accessibilityState={{ expanded: disclosure.expanded }}
            hitSlop={8}
            className="w-5 items-center"
            onPress={() => {
              void haptics.selection();
              disclosure.onToggle();
            }}
          >
            {disclosure.expanded ? (
              <ChevronDown size={16} color={String(muted)} />
            ) : (
              <ChevronRight size={16} color={String(muted)} style={MIRROR_IN_RTL} />
            )}
          </Pressable>
        ) : (
          <View className="w-5" />
        )
      ) : null}
      {leading}
      <Typography.Paragraph numberOfLines={1} className={accent ? "min-w-0 flex-1 text-accent-text" : "min-w-0 flex-1"}>
        {label}
      </Typography.Paragraph>
      {count ? (
        <Typography.Paragraph className="text-grouped-secondary">{format.number(count)}</Typography.Paragraph>
      ) : null}
      {current && !editing ? <Check size={18} color={String(accentColor)} /> : null}
      {editing && menu ? <RowMoreButton label={menu.label} actions={menu.actions} onAction={menu.onAction} /> : null}
    </Pressable>
  );
  if (!menu) return row;
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width === undefined ? (
        row
      ) : (
        <MenuView
          {...(isAndroid
            ? { ref: menuRef, colorScheme: theme === "dark" ? ("dark" as const) : ("light" as const) }
            : null)}
          shouldOpenOnLongPress
          actions={menu.actions}
          onPressAction={(event) => menu.onAction(event.nativeEvent.event)}
        >
          {row}
        </MenuView>
      )}
    </View>
  );
}

function useAccountStatus(account: EmailAccount, sync: EmailSyncStatus | undefined) {
  const { t, format } = useText();
  if (account.state === "error") return { text: t("mobile.email.account.failed"), className: "text-danger-text" };
  if (sync && sync.total > 0)
    return {
      text: t("mobile.email.account.syncing", { loaded: format.number(sync.loaded), total: format.number(sync.total) }),
      className: "text-grouped-secondary",
    };
  return null;
}

function AccountRow({
  account,
  sync,
  pictures,
  menu,
}: {
  account: EmailAccount;
  sync: EmailSyncStatus | undefined;
  pictures: SenderPictures;
  menu: { actions: MenuAction[]; label: string; onAction: (id: string) => void };
}) {
  const status = useAccountStatus(account, sync);
  const name = account.name || account.address;
  return (
    <View className="min-h-12 flex-row items-center gap-3 py-2.5 pr-4 pl-4">
      <SenderPicture
        person={{ name: account.name, address: account.address }}
        pictures={pictures(account.address)}
        size={ACCOUNT_PICTURE_SIZE}
      />
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={[name, account.name ? account.address : null, status?.text]
          .filter((part): part is string => Boolean(part))
          .join(", ")}
        className="min-w-0 flex-1"
      >
        <Typography.Paragraph numberOfLines={1} className="font-medium">
          {name}
        </Typography.Paragraph>
        {account.name ? (
          <Typography.Paragraph numberOfLines={1} className="text-grouped-secondary" style={typeScale.small}>
            {account.address}
          </Typography.Paragraph>
        ) : null}
        {status ? (
          <Typography.Paragraph numberOfLines={1} className={status.className} style={typeScale.small}>
            {status.text}
          </Typography.Paragraph>
        ) : null}
      </View>
      <RowMoreButton label={menu.label} actions={menu.actions} onAction={menu.onAction} />
    </View>
  );
}

export function EmailMailboxesScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const sheetStack = useNavigation().getParent();
  const { mailbox, access } = useEmailMailbox(serverId);
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const place = useMailboxState(mailbox, (state) => state.place);
  const query = useMailboxState(mailbox, (state) => state.query);
  const editing = useMailboxState(mailbox, (state) => state.editing);
  const collapsed = useMailboxState(mailbox, (state) => state.collapsed);
  const sync = useMailboxState(mailbox, (state) => state.sync);
  const pictures = useSenderPictures(serverId);
  const accent = String(useThemeColor("accent"));

  useEffect(() => () => mailbox.setEditing(false), [mailbox]);

  const context: MailboxMenuContext = {
    overview,
    drafts: access.drafts,
    canManage: access.canManage,
    canConnect: canConnectAccount(access, overview?.accounts.length ?? 0),
    canOrder: access.order,
    templates: access.templates,
    t,
  };
  const deps = { mailbox, serverId, context };
  const isCurrent = (candidate: EmailPlace) => query === "" && samePlace(place, candidate);
  const choose = (next: EmailPlace) => {
    mailbox.setEditing(false);
    if (!isCurrent(next)) mailbox.setPlace(next);
    sheetStack?.goBack();
  };
  const accounts = overview?.accounts ?? [];
  const tags = sortedTags(overview);
  const places = EMAIL_SYSTEM_PLACES.filter((kind) => kind !== "drafts" || access.drafts);
  const placeCount = (kind: EmailSystemPlace) =>
    kind === "inbox" || kind === "unread" ? inboxUnread(overview) : kind === "drafts" ? draftCount(overview) : 0;
  const markPlaceRead = (kind: EmailSystemPlace) => {
    if (!overview) return;
    for (const source of placeSources(overview, { kind }).filter((entry) => entry.unread > 0))
      mailbox.markFolderRead(source.accountId, source.path);
  };

  const sheetActions = sheetMenuActions(editing, context);
  const onSheetAction = (id: string) => runMailboxesAction(id, { mailbox, serverId });
  const header = isAndroid ? (
    <Stack.Screen
      options={{
        headerRight: () => (
          <EmailMenuButton
            plain
            label={t("mobile.email.action.more")}
            icon={Ellipsis}
            actions={sheetActions}
            onAction={onSheetAction}
          />
        ),
      }}
    />
  ) : (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t("mobile.email.action.more")}>
        {toolbarMenuItems(sheetActions, onSheetAction)}
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );

  if (!access.available || !overview || accounts.length === 0)
    return (
      <SettingsContent>
        {access.available && overview && access.canManage ? header : null}
        {!access.online ? (
          <EmailStatusNote icon={Mail} body={t("mobile.email.offline")} />
        ) : !access.available ? (
          <EmailStatusNote icon={Mail} body={t("mobile.email.unsupported")} />
        ) : !overview ? (
          <EmailStatusNote loading body={t("mobile.email.list.loading")} />
        ) : access.canManage ? (
          <EmailStatusNote
            icon={Mail}
            title={t("mobile.email.connect.title")}
            body={t("mobile.email.connect.body")}
            action={{ label: t("mobile.email.connect.title"), onPress: () => openConnect(serverId) }}
          />
        ) : (
          <EmailStatusNote icon={Mail} body={t("mobile.email.connect.ask")} />
        )}
      </SettingsContent>
    );

  return (
    <SettingsContent>
      {header}
      <SettingsSection>
        {places.map((kind) => {
          const Icon = PLACE_ICONS[kind];
          const readable = kind === "inbox" || kind === "unread";
          const name = t(EMAIL_PLACE_NAMES[kind]);
          return (
            <MailboxRow
              key={kind}
              leading={<Icon size={20} color={accent} />}
              label={name}
              count={placeCount(kind)}
              current={isCurrent({ kind })}
              menu={
                readable
                  ? {
                      label: t("mobile.email.side.more", { name }),
                      actions: [
                        {
                          id: "read",
                          title: t("mobile.email.action.markAllRead"),
                          image: "checkmark.circle",
                          attributes: {
                            disabled: placeSources(overview, { kind }).every((entry) => entry.unread === 0),
                          },
                        },
                      ],
                      onAction: (id) => {
                        if (id === "read") markPlaceRead(kind);
                      },
                    }
                  : undefined
              }
              onPress={() => choose({ kind })}
            />
          );
        })}
      </SettingsSection>
      {accounts.map((account) => {
        const tree = folderTree(overview, account.id, access.drafts);
        const collapsedSet = new Set(collapsed);
        const hidden = new Set<string>();
        const shown: EmailFolderEntry[] = [];
        for (const entry of tree) {
          if (
            entry.parent !== null &&
            (hidden.has(entry.parent) || collapsedSet.has(folderKey(account.id, entry.parent)))
          ) {
            hidden.add(entry.folder.path);
            continue;
          }
          shown.push(entry);
        }
        const accountName = account.name || account.address;
        return (
          <SettingsSection key={account.id}>
            <AccountRow
              account={account}
              sync={sync.find((status) => status.accountId === account.id)}
              pictures={pictures}
              menu={{
                label: t("mobile.email.side.more", { name: accountName }),
                actions: accountMenuActions(account, context),
                onAction: onSheetAction,
              }}
            />
            {shown.map((entry) => {
              const folder = entry.folder;
              const key = folderKey(account.id, folder.path);
              const target: EmailPlace = { kind: "folder", accountId: account.id, path: folder.path };
              const branched = tree.some((candidate) => candidate.parent === folder.path);
              return (
                <MailboxRow
                  key={key}
                  depth={entry.depth}
                  leading={<FolderGlyph icon={folder.icon} />}
                  label={folder.name}
                  count={folder.unread}
                  current={isCurrent(target)}
                  editing={editing}
                  disclosure={{
                    shown: branched,
                    expanded: !collapsed.includes(key),
                    label: t("mobile.email.folders.children", { name: folder.name }),
                    onToggle: () => mailbox.toggleCollapsed(key),
                  }}
                  menu={{
                    label: t("mobile.email.side.more", { name: folder.name }),
                    actions: folderMenuActions(entry, context),
                    onAction: (id) => runFolderAction(id, entry, deps),
                  }}
                  onPress={() => choose(target)}
                />
              );
            })}
            {editing || tree.length === 0 ? (
              <MailboxRow
                accent
                leading={<FolderPlus size={20} color={accent} />}
                label={t("mobile.email.folders.new")}
                onPress={() => openFolderName(serverId, { accountId: account.id })}
              />
            ) : null}
          </SettingsSection>
        );
      })}
      {tags.length > 0 ? (
        <SettingsSection title={t("mobile.email.tags.title")}>
          {tags.map((tag) => {
            const target: EmailPlace = { kind: "tag", tagId: tag.id };
            return (
              <MailboxRow
                key={tag.id}
                leading={
                  <View className="size-6 items-center justify-center">
                    <HueDot hue={tag.hue} size={12} />
                  </View>
                }
                label={tag.name}
                current={isCurrent(target)}
                editing={editing}
                menu={{
                  label: t("mobile.email.side.more", { name: tag.name }),
                  actions: tagMenuActions(tag, context),
                  onAction: (id) => runTagAction(id, tag, { mailbox, serverId }),
                }}
                onPress={() => choose(target)}
              />
            );
          })}
        </SettingsSection>
      ) : null}
    </SettingsContent>
  );
}
