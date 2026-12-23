import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { router } from "expo-router";
import { Typography } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useComposeBridge } from "../components/compose-bridge";

export function ComposeRewriteScreen() {
  const { t, errorMessage } = useText();
  const bridge = useComposeBridge();
  const [instruction, setInstruction] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    if (!bridge.current?.hasText()) router.back();
    return () => {
      mounted.current = false;
    };
  }, [bridge]);

  const rewrite = () => {
    const wish = instruction.trim();
    const current = bridge.current;
    if (wish.length === 0 || pending || !current) return;
    setPending(true);
    setError(null);
    current
      .rewrite(wish)
      .then(() => {
        if (!mounted.current) return;
        void haptics.notification("success");
        router.back();
      })
      .catch((cause: unknown) => {
        if (!mounted.current) return;
        void haptics.notification("error");
        setError(errorMessage(cause, t("mobile.emailCompose.suggestFailed")));
      })
      .finally(() => {
        if (mounted.current) setPending(false);
      });
  };

  return (
    <SheetScrollView
      contentContainerClassName="gap-4 px-4 pb-safe-offset-5 pt-5"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
    >
      <SheetSaveAction
        dirty={instruction.trim().length > 0}
        canSave={!pending}
        pending={pending}
        label={t("mobile.emailCompose.rewriteAction")}
        pendingLabel={t("mobile.emailCompose.rewriting")}
        onSave={rewrite}
      />
      <SheetFormField
        label={t("mobile.emailCompose.describeChange")}
        placeholder={t("mobile.emailCompose.rewritePlaceholder")}
        value={instruction}
        editable={!pending}
        autoFocus
        multiline
        maxLength={EMAIL_LIMITS.instruction}
        onChangeText={setInstruction}
      />
      {pending ? (
        <Typography.Paragraph accessibilityLiveRegion="polite" className="px-1 text-grouped-secondary">
          {t("mobile.emailCompose.rewriting")}
        </Typography.Paragraph>
      ) : null}
      {error ? (
        <Typography.Paragraph accessibilityRole="alert" className="px-1 text-danger-text">
          {error}
        </Typography.Paragraph>
      ) : null}
    </SheetScrollView>
  );
}
