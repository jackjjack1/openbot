import { Stack } from "expo-router/stack";
import { useCSSVariable } from "uniwind";
import { sheetStackOptions } from "@/shared/components/sheet-page-stack";
import { sheetBackHaptics } from "@/shared/lib/sheet-back-haptics";
import { useText } from "@/shared/lib/text";

export const unstable_settings = { anchor: "index" };

export default function EmailMailboxesLayout() {
  const { t } = useText();
  const background = String(useCSSVariable("--openbot-bg-sheet"));
  return (
    <Stack screenListeners={sheetBackHaptics} screenOptions={sheetStackOptions(background)}>
      <Stack.Screen name="index" options={{ title: t("mobile.email.mailboxes.title") }} />
      <Stack.Screen name="folder-name" options={{ title: t("mobile.email.folder.title") }} />
      <Stack.Screen name="folder-icon" options={{ title: t("mobile.email.folderIcon.title") }} />
      <Stack.Screen name="tag" options={{ title: t("mobile.email.tag.title") }} />
      <Stack.Screen name="senders" options={{ title: t("mobile.email.senders.title") }} />
      <Stack.Screen name="from" options={{ title: t("mobile.email.filter.fromTitle") }} />
      <Stack.Screen name="connect" options={{ title: t("mobile.emailAccounts.connectTitle") }} />
      <Stack.Screen name="account" options={{ title: t("mobile.emailAccounts.account.title") }} />
      <Stack.Screen name="templates" options={{ title: t("mobile.emailAccounts.templates.title") }} />
      <Stack.Screen name="template" options={{ title: t("mobile.emailAccounts.template.title") }} />
      <Stack.Screen name="signatures" options={{ title: t("mobile.emailAccounts.signatures.title") }} />
      <Stack.Screen name="signature" options={{ title: t("mobile.emailAccounts.signature.title") }} />
    </Stack>
  );
}
