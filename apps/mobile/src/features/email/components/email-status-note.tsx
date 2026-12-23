import { Button, Spinner, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";
import { typeScale } from "@/shared/lib/type-scale";
import type { OpenBotIcon } from "@/shared/ui/icons";

export function EmailStatusNote({
  icon: Icon,
  title,
  body,
  action,
  loading = false,
}: {
  icon?: OpenBotIcon;
  title?: string;
  body?: string;
  action?: { label: string; onPress: () => void };
  loading?: boolean;
}) {
  const foreground = String(useThemeColor("foreground"));
  return (
    <View className="items-center gap-3 px-8 py-12">
      {loading ? <Spinner size="sm" /> : null}
      {Icon ? <Icon size={36} color={foreground} /> : null}
      {title ? (
        <Typography.Heading className="text-center font-semibold" style={typeScale.chatName}>
          {title}
        </Typography.Heading>
      ) : null}
      {body ? (
        <Typography.Paragraph className="text-center text-muted" style={typeScale.preview}>
          {body}
        </Typography.Paragraph>
      ) : null}
      {action ? (
        <Button size="sm" variant="secondary" onPress={action.onPress}>
          <Button.Label>{action.label}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
