import { CHAT_COLOR_PRESETS } from "@openbot/brand/chat-colors";
import { EMAIL_TEMPLATE_DEFAULT_COLOR, isAvatarColor } from "@openbot/contracts/ipc";
import { Pressable, View } from "react-native";
import { useUniwind } from "uniwind";
import { readableOn } from "@/features/onboarding/model/onboarding-colors";
import { MessageColorPicker } from "@/features/settings/components/message-color-picker";
import { SettingsSection } from "@/features/settings/components/settings-content";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { Check } from "@/shared/ui/icons";
import { EMAIL_COLOR_KEYS } from "./email-account-text";

interface Swatch {
  id: string;
  color: string;
  label: string;
}

export function TemplateColorField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (color: string) => void;
}) {
  const { t } = useText();
  const { theme } = useUniwind();
  const presets: Swatch[] = [
    { id: "default", color: EMAIL_TEMPLATE_DEFAULT_COLOR, label: t("mobile.emailAccounts.template.colorDefault") },
    ...CHAT_COLOR_PRESETS.map(({ id, value: color }) => ({ id, color, label: t(EMAIL_COLOR_KEYS[id]) })),
  ];
  const swatches = presets.some((swatch) => swatch.color === value)
    ? presets
    : [...presets, { id: "custom", color: value, label: t("mobile.emailAccounts.template.colorCustom") }];
  const select = (color: string) => {
    if (color === value) return;
    void haptics.selection();
    onChange(color);
  };
  return (
    <SettingsSection title={t("mobile.emailAccounts.template.color")}>
      <View
        className="flex-row flex-wrap gap-3 px-4 py-3"
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.emailAccounts.template.color")}
      >
        {swatches.map((swatch) => {
          const checked = swatch.color === value;
          return (
            <Pressable
              key={swatch.id}
              accessibilityRole="radio"
              accessibilityLabel={swatch.label}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              hitSlop={4}
              onPress={() => select(swatch.color)}
            >
              {({ pressed }) => (
                <View
                  className="size-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: swatch.color, opacity: pressed && !checked ? 0.6 : 1 }}
                >
                  {checked ? <Check size={18} color={readableOn(swatch.color)} /> : null}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
      <MessageColorPicker
        value={isAvatarColor(value) ? value : EMAIL_TEMPLATE_DEFAULT_COLOR}
        disabled={disabled}
        dark={theme === "dark"}
        onChange={select}
      />
    </SettingsSection>
  );
}
