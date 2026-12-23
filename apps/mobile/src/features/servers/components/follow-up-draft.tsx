import * as Clipboard from "expo-clipboard";
import { Button, Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { SaveError } from "@/shared/components/save-error";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { InlineAction } from "@/shared/components/states/state-views";
import { useText } from "@/shared/lib/text";
import { Check, Copy } from "@/shared/ui/icons";

function useCopyDraft(text: string) {
  const { t } = useText();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const done = copied === text;
  const Icon = done ? Check : Copy;
  async function copy() {
    try {
      setError(null);
      if (await Clipboard.setStringAsync(text, { android: { isSensitive: true } })) setCopied(text);
    } catch (cause) {
      setError(cause);
    }
  }
  return {
    button: (
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        isDisabled={!text}
        accessibilityLabel={t(done ? "common.copied" : "common.copy")}
        onPress={() => void copy()}
      >
        <Icon size={20} color={muted} />
      </Button>
    ),
    failure: error ? <SaveError error={t("common.tryAgain")} cause={error} /> : null,
  };
}

export function FollowUpDraft({ text }: { text: string }) {
  const copy = useCopyDraft(text);
  return (
    <View className="gap-2">
      <View className="flex-row items-start gap-1 rounded-xl bg-sheet py-1 pr-1 pl-4">
        <Typography.Paragraph selectable className="min-w-0 flex-1 py-2">
          {text}
        </Typography.Paragraph>
        {copy.button}
      </View>
      {copy.failure}
    </View>
  );
}

export function EditableDraft({
  text,
  disabled,
  onChange,
}: {
  text: string;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  const { t } = useText();
  const copy = useCopyDraft(text);
  return (
    <View className="gap-2">
      <SheetFormField
        label={t("followUps.viewDraft")}
        hideLabel
        multiline
        editable={!disabled}
        value={text}
        trailing={copy.button}
        onChangeText={onChange}
      />
      {copy.failure}
    </View>
  );
}

export function FollowUpEvidence({ text, caption, onOpen }: { text: string; caption: string; onOpen?: () => void }) {
  const { t } = useText();
  return (
    <View className="gap-1">
      <View className="border-grouped-border border-l-2 pl-3">
        <Typography.Paragraph selectable>{text}</Typography.Paragraph>
      </View>
      <View className="flex-row flex-wrap items-center gap-x-3">
        <Typography.Paragraph type="body-xs" className="text-grouped-secondary">
          {caption}
        </Typography.Paragraph>
        {onOpen ? <InlineAction label={t("followUps.openChat")} onPress={onOpen} /> : null}
      </View>
    </View>
  );
}
