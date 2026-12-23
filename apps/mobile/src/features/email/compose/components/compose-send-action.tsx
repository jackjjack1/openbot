import { Stack } from "expo-router";
import { AndroidHeaderButton } from "@/shared/components/android-header-button";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { Send } from "@/shared/ui/icons";

export function ComposeSendAction({ canSend, onSend }: { canSend: boolean; onSend: () => void }) {
  const { t } = useText();
  const label = t("mobile.emailCompose.send");
  const press = () => {
    if (!canSend) return;
    void haptics.impact("light");
    onSend();
  };
  if (isAndroid)
    return (
      <AndroidHeaderButton
        placement="right"
        icon={Send}
        disabled={!canSend}
        accessibilityLabel={label}
        onPress={press}
      />
    );
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        disabled={!canSend}
        icon={isIOS ? "paperplane" : undefined}
        accessibilityLabel={label}
        onPress={press}
      >
        {label}
      </Stack.Toolbar.Button>
    </Stack.Toolbar>
  );
}
