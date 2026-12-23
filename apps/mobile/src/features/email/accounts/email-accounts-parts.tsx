import { router, useNavigation } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect } from "react";
import { View } from "react-native";
import { SettingsContent, SettingsNote } from "@/features/settings/components/settings-content";

export function EmailAccountsNote({ text }: { text: string }) {
  return (
    <SettingsContent>
      <SettingsNote>{text}</SettingsNote>
    </SettingsContent>
  );
}

export function ColorChip({ color }: { color: string }) {
  return <View className="size-5 rounded-md" style={{ backgroundColor: color }} />;
}

export function FormError({ error }: { error: string | null }) {
  return error ? (
    <Typography.Paragraph accessibilityRole="alert" className="px-4 text-danger-text">
      {error}
    </Typography.Paragraph>
  ) : null;
}

export function FormHint({ text }: { text: string | null }) {
  return text ? (
    <Typography.Paragraph type="body-sm" className="px-4 text-grouped-secondary">
      {text}
    </Typography.Paragraph>
  ) : null;
}

export function useBackWhenFinished(finished: boolean, closeSheet = false): void {
  const parent = useNavigation().getParent();
  useEffect(() => {
    if (!finished) return;
    if (closeSheet && parent) parent.goBack();
    else router.back();
  }, [finished, closeSheet, parent]);
}
