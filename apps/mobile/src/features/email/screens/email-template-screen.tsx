import {
  EMAIL_LIMITS,
  EMAIL_PICTURE_ERROR,
  EMAIL_TEMPLATE_DEFAULT_COLOR,
  EMAIL_TEMPLATE_DESIGNS,
  EMAIL_TEMPLATE_LIMITS,
  type EmailTemplate,
  type EmailTemplateDesign,
  type EmailTemplateInput,
  isEmailTemplateColor,
} from "@openbot/contracts/ipc";
import { Stack, useLocalSearchParams } from "expo-router";
import { Spinner, Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { EMAIL_DESIGN_KEYS, EMAIL_ERROR_KEYS } from "@/features/email/accounts/email-account-text";
import { EmailAccountsNote, FormError, useBackWhenFinished } from "@/features/email/accounts/email-accounts-parts";
import { limitName, useLibraryActions, withTemplate } from "@/features/email/accounts/email-library";
import {
  type PictureSlot,
  pickEmailPicture,
  prepareEmailPicture,
  usePictureUri,
  useRememberPicture,
} from "@/features/email/accounts/email-pictures";
import { EmailTemplatePreview } from "@/features/email/accounts/email-template-preview";
import { TemplateColorField } from "@/features/email/accounts/template-color-field";
import { TemplatePictureRows } from "@/features/email/accounts/template-picture-rows";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailTemplates } from "@/features/email/hooks/use-email-templates";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsPicker } from "@/features/settings/components/settings-controls";
import { RowIcon } from "@/features/settings/components/settings-row-icon";
import { SheetFormField } from "@/shared/components/sheet-form-field";
import { SheetSaveAction } from "@/shared/components/sheet-save-action";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useDiscardGuard } from "@/shared/lib/use-discard-guard";
import { Trash2 } from "@/shared/ui/icons";

function draftOf(template: EmailTemplate): EmailTemplateInput {
  return {
    id: template.id,
    name: template.name,
    subject: template.subject,
    text: template.text,
    design: template.design,
    color: template.color,
    logo: template.logo,
    picture: template.picture,
  };
}

function sameDraft(left: EmailTemplateInput, right: EmailTemplateInput): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function designOf(value: string | undefined): EmailTemplateDesign {
  return EMAIL_TEMPLATE_DESIGNS.find((design) => design === value) ?? "card";
}

export function EmailTemplateScreen() {
  const { t } = useText();
  const { serverId, templateId, design } = useLocalSearchParams<{
    serverId: string;
    templateId?: string;
    design?: string;
  }>();
  const access = useEmailAccess(serverId);
  const { library, isPending, isError } = useEmailTemplates(serverId);
  const found = templateId ? library.templates.find((entry) => entry.id === templateId) : undefined;
  const [kept, setKept] = useState<EmailTemplate | null>(null);
  if (found && found !== kept) setKept(found);
  const template = found ?? kept;
  if (!access.available) return <EmailAccountsNote text={t("mobile.emailAccounts.offline")} />;
  if (!access.templates) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.unsupported")} />;
  if (!templateId) {
    const chosen = designOf(design);
    return (
      <TemplateForm
        key={`new-${chosen}`}
        serverId={serverId}
        initial={{
          id: null,
          name: limitName(t("mobile.emailAccounts.templates.copyName", { name: t(EMAIL_DESIGN_KEYS[chosen]) })),
          subject: "",
          text: "",
          design: chosen,
          color: EMAIL_TEMPLATE_DEFAULT_COLOR,
          logo: null,
          picture: null,
        }}
      />
    );
  }
  if (template) return <TemplateForm key={template.id} serverId={serverId} initial={draftOf(template)} />;
  if (isError) return <EmailAccountsNote text={t("mobile.emailAccounts.templates.loadFailed")} />;
  if (isPending)
    return (
      <SettingsContent>
        <Spinner className="self-center" />
      </SettingsContent>
    );
  return <EmailAccountsNote text={t("mobile.emailAccounts.template.missing")} />;
}

function TemplateForm({ serverId, initial }: { serverId: string; initial: EmailTemplateInput }) {
  const { t, errorMessage } = useText();
  const { theme } = useUniwind();
  const {
    host,
    updateLibrary,
    toast,
    pending,
    busy: removing,
    error,
    setError,
    confirmRemove,
  } = useLibraryActions(serverId, "template");
  const { library } = useEmailTemplates(serverId);
  const rememberPicture = useRememberPicture(serverId);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<PictureSlot | null>(null);
  const [finished, setFinished] = useState(false);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const logoUri = usePictureUri(serverId, host, draft.logo);
  const pictureUri = usePictureUri(serverId, host, draft.picture);

  const isNew = draft.id === null;
  const changed = !sameDraft(draft, baseline);
  const valid = draft.name.trim().length > 0 && isEmailTemplateColor(draft.color);
  const full = isNew && library.templates.length >= EMAIL_TEMPLATE_LIMITS.templates;
  const busy = saving || removing;
  const change = (patch: Partial<EmailTemplateInput>) => setDraft((current) => ({ ...current, ...patch }));

  useDiscardGuard(!finished && (changed || busy || uploading !== null), { busy: () => pending.current });
  useBackWhenFinished(finished);

  async function save() {
    if (!host || !valid || full || pending.current || uploading !== null) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await host.saveTemplate({ ...draft, name: draft.name.trim() });
      if (!result.ok) {
        void haptics.notification("error");
        setError(t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      void haptics.notification("success");
      toast(t("mobile.emailAccounts.templates.saved", { name: result.template.name }));
      if (isNew) {
        setFinished(true);
      } else {
        const saved = draftOf(result.template);
        setBaseline(saved);
        setDraft(saved);
      }
      updateLibrary(withTemplate(result.template));
    } catch (cause) {
      void haptics.notification("error");
      setError(errorMessage(cause, t("mobile.emailAccounts.template.saveFailed")));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function upload(slot: PictureSlot) {
    if (!host || uploading !== null) return;
    setPictureError(null);
    const failed = t("mobile.emailAccounts.template.pictureFailed");
    try {
      const asset = await pickEmailPicture();
      if (!asset) return;
      setUploading(slot);
      const prepared = await prepareEmailPicture(asset, slot);
      if (!prepared) {
        setPictureError(failed);
        return;
      }
      const result = await host.addPicture(prepared);
      if (!result.ok) {
        setPictureError(result.error === EMAIL_PICTURE_ERROR ? failed : t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      rememberPicture(result.picture.id, prepared);
      setDraft((current) =>
        slot === "logo" ? { ...current, logo: result.picture } : { ...current, picture: result.picture },
      );
    } catch (cause) {
      setPictureError(errorMessage(cause, failed));
    } finally {
      setUploading(null);
    }
  }

  const removePicture = (slot: PictureSlot) => {
    void haptics.impact("soft");
    change(slot === "logo" ? { logo: null } : { picture: null });
  };

  return (
    <SettingsContent>
      <Stack.Screen options={{ title: baseline.name.trim() || t("mobile.emailAccounts.templates.new") }} />
      <SheetSaveAction
        dirty={isNew || changed}
        canSave={host !== null && valid && !full && uploading === null && !finished}
        pending={saving}
        label={isNew ? t("mobile.emailAccounts.template.create") : t("mobile.emailAccounts.template.save")}
        onSave={() => void save()}
      />
      <SheetFormField
        label={t("mobile.emailAccounts.template.name")}
        placeholder={t("mobile.emailAccounts.template.namePlaceholder")}
        value={draft.name}
        onChangeText={(name) => change({ name })}
        editable={!busy}
        maxLength={EMAIL_TEMPLATE_LIMITS.name}
        returnKeyType="done"
      />
      <SettingsSection>
        <SettingsRow
          trailing={
            <SettingsPicker<EmailTemplateDesign>
              value={draft.design}
              options={EMAIL_TEMPLATE_DESIGNS.map((design) => ({ value: design, label: t(EMAIL_DESIGN_KEYS[design]) }))}
              enabled={!busy}
              dark={theme === "dark"}
              label={t("mobile.emailAccounts.template.design")}
              onChange={(design) => {
                if (design !== draft.design) change({ design });
              }}
            />
          }
        >
          <Typography.Paragraph>{t("mobile.emailAccounts.template.design")}</Typography.Paragraph>
        </SettingsRow>
      </SettingsSection>
      <TemplateColorField value={draft.color} disabled={busy} onChange={(color) => change({ color })} />
      <TemplatePictureRows
        logo={{ picture: draft.logo, uri: logoUri }}
        picture={{ picture: draft.picture, uri: pictureUri }}
        uploading={uploading}
        disabled={busy || host === null}
        error={pictureError}
        onUpload={(slot) => void upload(slot)}
        onRemove={removePicture}
      />
      <SheetFormField
        label={t("mobile.emailAccounts.template.subject")}
        placeholder={t("mobile.emailAccounts.template.subjectPlaceholder")}
        value={draft.subject}
        onChangeText={(subject) => change({ subject })}
        editable={!busy}
        maxLength={EMAIL_LIMITS.subject}
      />
      <SheetFormField
        label={t("mobile.emailAccounts.template.text")}
        placeholder={t("mobile.emailAccounts.template.sample")}
        value={draft.text}
        onChangeText={(text) => change({ text })}
        editable={!busy}
        maxLength={EMAIL_LIMITS.text}
        multiline
      />
      <View className="gap-2">
        <Typography type="body-xs" className="px-4 text-grouped-secondary">
          {t("mobile.emailAccounts.template.preview")}
        </Typography>
        <EmailTemplatePreview
          style={{ design: draft.design, color: draft.color, logo: draft.logo, picture: draft.picture }}
          subject={draft.subject || draft.name || t("mobile.emailAccounts.template.title")}
          text={draft.text.trim() === "" ? t("mobile.emailAccounts.template.sample") : draft.text}
          logoUri={logoUri}
          pictureUri={pictureUri}
          label={t("mobile.emailAccounts.template.previewLabel")}
        />
      </View>
      <FormError error={full ? t("mobile.emailAccounts.templates.full") : error} />
      {isNew ? null : (
        <SettingsSection>
          <SettingsRow
            leading={removing ? <Spinner size="sm" /> : <RowIcon icon={Trash2} tone="danger" />}
            disclosure={false}
            disabled={busy || host === null}
            onPress={() => confirmRemove(baseline, () => setFinished(true))}
          >
            <Typography.Paragraph className="text-danger-text">
              {t("mobile.emailAccounts.template.delete")}
            </Typography.Paragraph>
          </SettingsRow>
        </SettingsSection>
      )}
    </SettingsContent>
  );
}
