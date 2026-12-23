import { EMAIL_FOLDER_NAME_WILDCARDS, EMAIL_LIMITS, emailFolderNameAllowed } from "@openbot/contracts/ipc";
import { Stack, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useRef, useState } from "react";
import { useBackWhenFinished } from "@/features/email/accounts/email-accounts-parts";
import { useEmailMailbox, useMailboxState } from "@/features/email/hooks/use-email-mailbox";
import { folderDelimiter, folderOf, sameName } from "@/features/email/model/email-model";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";

export function EmailFolderNameScreen() {
  const { t } = useText();
  const params = useLocalSearchParams<{
    serverId: string;
    accountId: string;
    parentPath?: string;
    path?: string;
    key?: string;
    sender?: string;
  }>();
  const { serverId, accountId } = params;
  const { mailbox, access } = useEmailMailbox(serverId);
  const overview = useMailboxState(mailbox, (state) => state.overview);
  const renaming = params.path ? folderOf(overview, accountId, params.path) : undefined;
  const parent = params.parentPath ? folderOf(overview, accountId, params.parentPath) : undefined;
  const [initialName] = useState(renaming?.name ?? "");
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const [finished, setFinished] = useState(false);

  const trimmed = name.trim();
  const parentPath = renaming ? renaming.parentPath : (params.parentPath ?? null);
  const delimiter = folderDelimiter(overview, accountId);
  const refused = trimmed !== "" && !emailFolderNameAllowed(trimmed, delimiter);
  const taken =
    trimmed !== "" &&
    (overview?.folders ?? []).some(
      (folder) =>
        folder.accountId === accountId &&
        folder.parentPath === parentPath &&
        folder.path !== params.path &&
        sameName(folder.name, trimmed),
    );
  const problem = refused
    ? t("mobile.email.folders.badName", {
        characters: [...EMAIL_FOLDER_NAME_WILDCARDS, delimiter].filter(Boolean).join(" "),
      })
    : taken
      ? t("mobile.email.folders.taken", { name: trimmed })
      : null;
  const available = access.available && overview !== null && (!params.path || renaming !== undefined);
  const dirty = trimmed !== initialName;
  const valid = trimmed !== "" && problem === null;
  useDiscardGuard(!finished && (dirty || saving), { busy: () => pending.current });
  useBackWhenFinished(finished, params.key !== undefined);

  async function save() {
    if (!available || !valid || !dirty || finished || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    const saved = renaming
      ? await mailbox.renameFolder(accountId, renaming.path, trimmed)
      : await mailbox.createFolder(accountId, parentPath, trimmed);
    pending.current = false;
    setSaving(false);
    if (saved === null) {
      void haptics.notification("error");
      setError(t("mobile.email.page.failed"));
      return;
    }
    void haptics.notification("success");
    const item = !renaming && params.key ? mailbox.item(params.key) : undefined;
    if (item) {
      if (params.sender === "1") mailbox.fileSender(item.accountId, item.from.address, saved);
      else mailbox.move(item.key, saved);
    }
    setFinished(true);
  }

  const title = renaming
    ? t("mobile.email.folders.renameTitle")
    : parent
      ? t("mobile.email.folders.newIn", { name: parent.name })
      : t("mobile.email.folders.new");

  return (
    <SheetScrollView
      className="bg-sheet"
      contentContainerClassName="gap-5 px-5 pb-safe-offset-5 pt-5"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title }} />
      <SheetSaveAction
        dirty={dirty}
        canSave={available && valid}
        pending={saving}
        label={renaming ? t("mobile.email.folders.save") : t("mobile.email.folders.create")}
        onSave={() => void save()}
      />
      <SheetFormField
        label={t("mobile.email.folders.name")}
        placeholder={t("mobile.emailAccounts.folder.namePlaceholder")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          setError(null);
        }}
        editable={!saving}
        maxLength={EMAIL_LIMITS.folderName}
        autoFocus
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        error={dirty ? (problem ?? undefined) : undefined}
      />
      {!access.available ? (
        <Typography.Paragraph className="text-muted">
          {access.online ? t("mobile.email.unsupported") : t("mobile.email.offline")}
        </Typography.Paragraph>
      ) : null}
      {error ? <Typography.Paragraph className="text-danger-text">{error}</Typography.Paragraph> : null}
    </SheetScrollView>
  );
}
