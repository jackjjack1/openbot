import { Stack } from "expo-router";
import { AndroidHeaderButton } from "@/shared/components/android-header-button";
import { haptics } from "@/shared/lib/haptics";
import { isAndroid } from "@/shared/lib/platform";
import { Plus } from "@/shared/ui/icons";

export function EmailAddHeaderButton({
  label,
  hidden,
  disabled,
  onPress,
}: {
  label: string;
  hidden: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const add = () => {
    if (hidden || disabled) return;
    void haptics.impact("light");
    onPress();
  };
  if (isAndroid)
    return (
      <AndroidHeaderButton
        placement="right"
        icon={Plus}
        accessibilityLabel={label}
        hidden={hidden}
        disabled={disabled}
        onPress={add}
      />
    );
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button icon="plus" accessibilityLabel={label} hidden={hidden} disabled={disabled} onPress={add} />
    </Stack.Toolbar>
  );
}
