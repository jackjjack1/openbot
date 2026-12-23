import type { EmailTemplatePicture } from "@openbot/contracts/ipc";
import { Image } from "expo-image";
import { Spinner, Typography } from "heroui-native";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { useText } from "@/shared/lib/text";
import { ImagePlus, Trash2 } from "@/shared/ui/icons";
import type { PictureSlot } from "./email-pictures";

const THUMBNAIL_SIZE = 32;

interface SlotState {
  picture: EmailTemplatePicture | null;
  uri: string | null;
}

function PictureLeading({ uri, busy }: { uri: string | null; busy: boolean }) {
  if (busy) return <Spinner size="sm" />;
  if (uri)
    return (
      <Image
        source={{ uri }}
        contentFit="contain"
        style={{ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE, borderRadius: 6 }}
        accessibilityIgnoresInvertColors
      />
    );
  return <RowIcon icon={ImagePlus} tone="accent" />;
}

export function TemplatePictureRows({
  logo,
  picture,
  uploading,
  disabled,
  error,
  onUpload,
  onRemove,
}: {
  logo: SlotState;
  picture: SlotState;
  uploading: PictureSlot | null;
  disabled: boolean;
  error: string | null;
  onUpload: (slot: PictureSlot) => void;
  onRemove: (slot: PictureSlot) => void;
}) {
  const { t } = useText();
  const slots = [
    {
      slot: "logo" as const,
      state: logo,
      label: t("mobile.emailAccounts.template.logo"),
      removeLabel: t("mobile.emailAccounts.template.removeLogo"),
    },
    {
      slot: "picture" as const,
      state: picture,
      label: t("mobile.emailAccounts.template.picture"),
      removeLabel: t("mobile.emailAccounts.template.removePicture"),
    },
  ];
  return (
    <SettingsSection title={t("mobile.emailAccounts.template.pictures")} footer={error}>
      {slots.flatMap(({ slot, state, label, removeLabel }) => {
        const busy = uploading === slot;
        const action = state.picture
          ? t("mobile.emailAccounts.template.replacePicture")
          : t("mobile.emailAccounts.template.addPicture");
        const rows = [
          <SettingsRow
            key={slot}
            leading={<PictureLeading uri={state.uri} busy={busy} />}
            supportingText={
              busy
                ? t("mobile.emailAccounts.template.uploading")
                : state.picture
                  ? t("mobile.emailAccounts.template.pictureAdded")
                  : t("mobile.emailAccounts.template.pictureNone")
            }
            accessibilityLabel={`${label}, ${action}`}
            disclosure={false}
            disabled={disabled || uploading !== null}
            trailing={
              <Typography.Paragraph type="body-sm" className="text-accent-text">
                {action}
              </Typography.Paragraph>
            }
            onPress={() => onUpload(slot)}
          >
            <Typography.Paragraph>{label}</Typography.Paragraph>
          </SettingsRow>,
        ];
        if (state.picture && !busy)
          rows.push(
            <SettingsRow
              key={`${slot}-remove`}
              leading={<RowIcon icon={Trash2} tone="danger" />}
              disclosure={false}
              disabled={disabled || uploading !== null}
              onPress={() => onRemove(slot)}
            >
              <Typography.Paragraph className="text-danger-text">{removeLabel}</Typography.Paragraph>
            </SettingsRow>,
          );
        return rows;
      })}
    </SettingsSection>
  );
}
