import { type DashboardPageView, isDashboardPagePassword } from "@openbot/contracts/ipc";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, Typography } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "@/features/chat/components/use-copy-message";
import {
  publishAction,
  useDashboardPage,
  useDashboardPageChange,
  useDashboardPageList,
} from "@/features/dashboard/model/use-dashboard-pages";
import { SaveError } from "@/shared/components/save-error";
import { SheetCloseAction } from "@/shared/components/sheet-close-action";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { haptics } from "@/shared/lib/haptics";
import { useSaveFailure } from "@/shared/lib/save-failure";
import { showConfirmSheet } from "@/shared/lib/state-feedback";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";

export function DashboardPublishScreen() {
  const { t } = useText();
  const { serverId, pageId } = useLocalSearchParams<{ serverId: string; pageId: string }>();
  const { query: list } = useDashboardPageList(serverId);
  const { data: page, refetch } = useDashboardPage(serverId, pageId);
  const allowed = list.data?.canPublish === true;
  return (
    <SheetScrollView
      className="bg-sheet"
      contentContainerClassName="gap-5 px-5 pb-safe-offset-5 pt-5"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
    >
      {page && allowed ? (
        <PublishForm
          serverId={serverId}
          opened={page}
          loadLatest={async () => (await refetch({ cancelRefetch: false })).data ?? null}
        />
      ) : (
        <Typography.Paragraph className="text-muted">
          {list.isPending || page === undefined ? t("common.loading") : t("dashboard.error.load")}
        </Typography.Paragraph>
      )}
    </SheetScrollView>
  );
}

function PublishForm({
  serverId,
  opened,
  loadLatest,
}: {
  serverId: string;
  opened: DashboardPageView;
  loadLatest: () => Promise<DashboardPageView | null>;
}) {
  const { t, errorMessage } = useText();
  const change = useDashboardPageChange(serverId);
  const [page, setPage] = useState(opened);
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [finished, setFinished] = useState(false);
  const { failure, fail, clear } = useSaveFailure();
  const pending = useRef(false);
  const published = page.publicUrl !== undefined;
  const title = published
    ? t("dashboard.doc.password.title", { title: page.title })
    : t("dashboard.doc.publishConfirm.title", { title: page.title });
  const description = published
    ? t("dashboard.doc.password.text")
    : password
      ? t("dashboard.doc.publishConfirm.protectedText")
      : t("dashboard.doc.publishConfirm.text");
  useDiscardGuard(!finished && (password !== "" || saving), { busy: () => pending.current });
  useEffect(() => {
    if (finished) router.back();
  }, [finished]);

  async function publish(next: string | null) {
    if (pending.current || finished) return;
    pending.current = true;
    setSaving(true);
    clear();
    try {
      const list = await change(publishAction(page, next));
      const url = published ? undefined : list.pages.find((entry) => entry.id === page.id)?.publicUrl;
      const copied = url !== undefined && (await copyToClipboard(url, "mobile.browser.notice.copyLinkFailed", t));
      if (url === undefined) void haptics.notification("success");
      setFinished(true);
      if (copied) showConfirmSheet(t("dashboard.doc.linkCopied"), url);
    } catch (error) {
      void haptics.notification("error");
      fail(error, errorMessage(error, t("dashboard.error.change")));
      pending.current = false;
      setSaving(false);
      const latest = await loadLatest();
      if (latest && !pending.current) setPage(latest);
    }
  }

  function changePassword(next: string | null) {
    if (!page.publicOutdated && next !== null) {
      void publish(next);
      return;
    }
    showConfirmSheet(
      t("dashboard.doc.publishConfirm.title", { title: page.title }),
      next === null ? t("dashboard.doc.publishConfirm.text") : t("dashboard.doc.publishConfirm.protectedText"),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("dashboard.doc.updatePublic"), onPress: () => void publish(next) },
      ],
    );
  }

  function save() {
    if (password === "" && !published) {
      void publish(null);
      return;
    }
    if (!isDashboardPagePassword(password)) {
      setInvalid(true);
      return;
    }
    if (published) changePassword(password);
    else void publish(password);
  }

  return (
    <>
      <Stack.Screen options={{ title: published ? t("dashboard.doc.password.label") : t("dashboard.doc.publish") }} />
      <SheetCloseAction
        disabled={saving}
        onPress={() => {
          void haptics.impact("soft");
          router.back();
        }}
      />
      <SheetSaveAction
        dirty={!published || password !== ""}
        canSave={!finished}
        pending={saving}
        label={published ? t("dashboard.doc.password.save") : t("dashboard.doc.publishConfirm.confirm")}
        onSave={save}
      />
      <Typography.Paragraph weight="semibold">{title}</Typography.Paragraph>
      <Typography.Paragraph className="text-grouped-secondary">{description}</Typography.Paragraph>
      <SheetFormField
        label={published ? t("dashboard.doc.password.label") : t("dashboard.doc.password.optional")}
        hint={t("dashboard.doc.password.hint")}
        error={invalid ? t("dashboard.doc.password.invalid") : undefined}
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setInvalid(false);
          clear();
        }}
        editable={!saving}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      {page.protected ? (
        <Button variant="danger-soft" isDisabled={saving} onPress={() => changePassword(null)}>
          <Button.Label>{t("dashboard.doc.password.remove")}</Button.Label>
        </Button>
      ) : null}
      <SaveError failure={failure} />
    </>
  );
}
