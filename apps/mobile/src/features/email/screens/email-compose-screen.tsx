import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, Spinner, Typography } from "heroui-native";
import { useMemo } from "react";
import { View } from "react-native";
import { ComposeEditor } from "@/features/email/compose/components/compose-editor";
import {
  type ComposeParams,
  type ComposeSourceState,
  useComposeSource,
} from "@/features/email/compose/hooks/use-compose-source";
import { useSheetOpened } from "@/features/email/compose/hooks/use-open-focus";
import { composeModeOf } from "@/features/email/compose/model/compose-state";
import { SheetCloseAction } from "@/shared/components/sheet-close-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { useText } from "@/shared/lib/text";

export function EmailComposeScreen() {
  const params = useLocalSearchParams<{
    serverId: string;
    mode?: string;
    accountId?: string;
    refs?: string;
    to?: string;
    subject?: string;
    restore?: string;
  }>();
  const compose = useMemo<ComposeParams>(
    () => ({
      serverId: params.serverId,
      mode: composeModeOf(params.mode),
      accountId: params.accountId,
      refs: params.refs,
      to: params.to,
      subject: params.subject,
      restore: params.restore,
    }),
    [params.serverId, params.mode, params.accountId, params.refs, params.to, params.subject, params.restore],
  );
  const state = useComposeSource(compose);
  const opened = useSheetOpened();
  if (state.kind === "ready")
    return (
      <ComposeEditor key={state.key} source={state.source} opened={opened} reopened={params.restore !== undefined} />
    );
  return <ComposeStatus state={state} />;
}

function ComposeStatus({ state }: { state: Exclude<ComposeSourceState, { kind: "ready" }> }) {
  const { t } = useText();
  const note =
    state.kind === "unavailable"
      ? t("mobile.emailCompose.unavailable")
      : state.kind === "noAccount"
        ? t("mobile.emailCompose.noAccount")
        : state.kind === "failed"
          ? t("mobile.emailCompose.loadFailed")
          : null;
  return (
    <SheetScrollView contentContainerClassName="gap-4 px-5 pb-safe-offset-5 pt-5">
      <Stack.Screen options={{ title: t("mobile.emailCompose.title") }} />
      <SheetCloseAction onPress={() => router.back()} />
      {note === null ? (
        <View className="flex-row items-center gap-3 px-1 py-4">
          <Spinner size="sm" />
          <Typography.Paragraph className="text-grouped-secondary">
            {t("mobile.emailCompose.loading")}
          </Typography.Paragraph>
        </View>
      ) : (
        <View className="gap-3 px-1 py-4">
          <Typography.Paragraph className="text-grouped-secondary">{note}</Typography.Paragraph>
          {state.kind === "failed" ? (
            <Button size="sm" variant="secondary" className="self-start" onPress={state.retry}>
              <Button.Label>{t("common.retry")}</Button.Label>
            </Button>
          ) : null}
        </View>
      )}
    </SheetScrollView>
  );
}
