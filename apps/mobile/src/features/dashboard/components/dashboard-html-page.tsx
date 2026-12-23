import type { DashboardPageView } from "@openbot/contracts/ipc";
import { Button, Spinner, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useState } from "react";
import { View } from "react-native";
import { HtmlPage } from "@/features/chat/components/html-page";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";

export function DashboardPageLoading() {
  const { t } = useText();
  const [muted] = useThemeColor(["muted"]);
  return (
    <View
      pointerEvents="none"
      className="absolute inset-0 items-center justify-center"
      accessible
      accessibilityLabel={t("common.loading")}
    >
      <Spinner color={String(muted)} />
    </View>
  );
}

export function DashboardHtmlPage({
  page,
  html,
  remoteContent,
  bottomInset,
  coveredBottom,
  onQuote,
  onMessage,
}: {
  page: DashboardPageView;
  html: string;
  remoteContent: boolean;
  bottomInset: number;
  coveredBottom: number;
  onQuote: ((text: string) => void) | undefined;
  onMessage: ((text: string) => void) | undefined;
}) {
  const { t } = useText();
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  if (!HtmlPage || failed)
    return (
      <View className="items-start gap-3 px-5 pt-2">
        <Typography.Paragraph className="text-text-secondary">{t("dashboard.error.load")}</Typography.Paragraph>
        {HtmlPage ? (
          <Button size="sm" variant="secondary" onPress={() => setFailed(false)}>
            <Button.Label>{t("common.retry")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );
  const scripts = remoteContent || running;
  return (
    <View className="flex-1">
      {scripts ? null : (
        <View className="flex-row items-center gap-3 px-5 pb-3">
          <Typography.Paragraph className="min-w-0 flex-1 text-muted" style={typeScale.caption}>
            {t("mobile.server.dashboard.pageStatic")}
          </Typography.Paragraph>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              void haptics.selection();
              setReady(false);
              setRunning(true);
            }}
          >
            <Button.Label>{t("mobile.chat.preview.runPage")}</Button.Label>
          </Button>
        </View>
      )}
      <View className="flex-1">
        <HtmlPage
          source={html}
          title={page.title}
          mode="screen"
          scripts={scripts}
          insets={{ top: 0, bottom: bottomInset }}
          coveredBottom={coveredBottom}
          onFailed={() => setFailed(true)}
          onMessage={onMessage}
          quoteLabel={t("mobile.server.dashboard.quote")}
          onQuote={onQuote}
          onReady={() => setReady(true)}
        />
        {ready ? null : <DashboardPageLoading />}
      </View>
    </View>
  );
}
