import { Stack } from "expo-router/stack";
import { useCSSVariable } from "uniwind";
import { ComposeBridgeProvider } from "@/features/email/compose/components/compose-bridge";
import { sheetStackOptions } from "@/shared/components/sheet-page-stack";
import { sheetBackHaptics } from "@/shared/lib/sheet-back-haptics";
import { useText } from "@/shared/lib/text";

export const unstable_settings = { anchor: "index" };

export default function EmailComposeLayout() {
  const { t } = useText();
  const background = String(useCSSVariable("--openbot-bg-sheet"));
  return (
    <ComposeBridgeProvider>
      <Stack screenListeners={sheetBackHaptics} screenOptions={sheetStackOptions(background)}>
        <Stack.Screen name="index" options={{ title: t("mobile.emailCompose.title") }} />
        <Stack.Screen name="suggestions" options={{ title: t("mobile.emailCompose.suggestTitle") }} />
        <Stack.Screen name="rewrite" options={{ title: t("mobile.emailCompose.improve") }} />
        <Stack.Screen name="dictation-cleanup" options={{ title: t("mobile.emailCompose.cleanupTitle") }} />
        <Stack.Screen name="dictation-cleanup-model" options={{ title: t("mobile.emailCompose.cleanModel") }} />
        <Stack.Screen name="templates" options={{ title: t("mobile.emailAccounts.templates.title") }} />
        <Stack.Screen name="template" options={{ title: t("mobile.emailAccounts.template.title") }} />
        <Stack.Screen name="signatures" options={{ title: t("mobile.emailAccounts.signatures.title") }} />
        <Stack.Screen name="signature" options={{ title: t("mobile.emailAccounts.signature.title") }} />
      </Stack>
    </ComposeBridgeProvider>
  );
}
