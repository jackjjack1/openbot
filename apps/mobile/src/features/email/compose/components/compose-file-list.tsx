import type { AttachmentSummary } from "@openbot/contracts/ipc";
import { Button, Spinner, Typography } from "heroui-native";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { FileText, X } from "@/shared/ui/icons";
import type { ComposeUpload } from "../hooks/use-compose-files";

export function ComposeFileList({
  attached,
  uploads,
  disabled,
  onRemove,
}: {
  attached: readonly AttachmentSummary[];
  uploads: readonly ComposeUpload[];
  disabled: boolean;
  onRemove: (file: AttachmentSummary) => void;
}) {
  const { t, format } = useText();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  if (attached.length === 0 && uploads.length === 0) return null;
  return (
    <SettingsSection title={t("mobile.emailCompose.attachments")}>
      {attached.map((file) => (
        <SettingsRow
          key={file.id}
          leading={<FileText size={18} color={muted} />}
          supportingText={format.fileSize(file.size)}
          trailing={
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              isDisabled={disabled}
              accessibilityLabel={t("mobile.emailCompose.removeFile", { name: file.name })}
              onPress={() => {
                void haptics.selection();
                onRemove(file);
              }}
            >
              <X size={16} color={muted} />
            </Button>
          }
        >
          <Typography.Paragraph numberOfLines={1}>{file.name}</Typography.Paragraph>
        </SettingsRow>
      ))}
      {uploads.map((upload) => (
        <SettingsRow
          key={upload.key}
          leading={<FileText size={18} color={muted} />}
          supportingText={`${format.fileSize(upload.size)} · ${t("mobile.emailCompose.uploading")}`}
          trailing={
            <View className="px-2">
              <Spinner size="sm" />
            </View>
          }
        >
          <Typography.Paragraph numberOfLines={1}>{upload.name}</Typography.Paragraph>
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}
