import {
  EMAIL_TEMPLATE_DESIGNS,
  type EmailRewrite,
  type EmailTemplateDesign,
  type EmailTemplateLibrary,
} from "@openbot/contracts/ipc";
import type { MobileTextKey } from "@openbot/i18n/mobile";
import { Button, Spinner } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import { GLASS_CAPSULE_HEIGHT, GlassCapsule } from "@/shared/components/glass-capsule";
import { type MenuAction, MenuView } from "@/shared/components/menu-view";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { useLiquidGlass } from "@/shared/lib/use-liquid-glass";
import {
  Ellipsis,
  Mic,
  type OpenBotIcon,
  Palette,
  Paperclip,
  Signature,
  Square,
  WandSparkles,
} from "@/shared/ui/icons";
import type { ComposeDictation } from "../hooks/use-compose-dictation";
import {
  COMPOSE_DESIGN_NAMES,
  type ComposeTemplate,
  designChoice,
  designKey,
  designOfKey,
  templateChoice,
} from "../model/compose-templates";

type Rewrite = Exclude<EmailRewrite, "custom">;

const REWRITES = [
  { id: "improve", label: "mobile.emailCompose.rewrite.improve" },
  { id: "shorter", label: "mobile.emailCompose.rewrite.shorter" },
  { id: "friendlier", label: "mobile.emailCompose.rewrite.friendlier" },
  { id: "formal", label: "mobile.emailCompose.rewrite.formal" },
] as const satisfies readonly { id: Rewrite; label: MobileTextKey }[];

export interface ComposeTemplateTools {
  library: EmailTemplateLibrary;
  chosen: ComposeTemplate | null;
  signatureId: string | null;
  onTemplate: (choice: ComposeTemplate | null, text: { subject: string; text: string } | null) => void;
  onSignature: (id: string | null) => void;
  onManageTemplates: () => void;
  onManageSignatures: () => void;
}

export interface ComposeSuggestTools {
  hasText: boolean;
  rewriting: boolean;
  canUndo: boolean;
  onSuggest: () => void;
  onRewrite: (rewrite: Rewrite) => void;
  onDescribe: () => void;
  onUndo: () => void;
}

function useMenuScheme(): "dark" | "light" {
  const { theme } = useUniwind();
  return theme === "dark" ? "dark" : "light";
}

function ToolIcon({ icon: Icon, label }: { icon: OpenBotIcon; label: string }) {
  const foreground = String(useThemeColor("foreground"));
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center"
    >
      <Icon size={21} color={foreground} />
    </View>
  );
}

function ToolMenu({
  icon,
  label,
  disabled,
  actions,
  onAction,
}: {
  icon: OpenBotIcon;
  label: string;
  disabled: boolean;
  actions: MenuAction[];
  onAction: (id: string) => void;
}) {
  const colorScheme = useMenuScheme();
  if (disabled)
    return (
      <View style={{ opacity: 0.4 }} accessibilityState={{ disabled: true }}>
        <ToolIcon icon={icon} label={label} />
      </View>
    );
  return (
    <MenuView
      colorScheme={colorScheme}
      title={label}
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        void haptics.selection();
        onAction(nativeEvent.event);
      }}
    >
      <ToolIcon icon={icon} label={label} />
    </MenuView>
  );
}

function ToolButton({
  icon: Icon,
  label,
  disabled,
  busy = false,
  onPress,
}: {
  icon: OpenBotIcon;
  label: string;
  disabled: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const foreground = String(useThemeColor("foreground"));
  return (
    <Button
      isIconOnly
      variant="ghost"
      isDisabled={disabled}
      accessibilityLabel={label}
      onPress={() => {
        void haptics.selection();
        onPress();
      }}
    >
      {busy ? <Spinner size="sm" /> : <Icon size={21} color={foreground} />}
    </Button>
  );
}

function TemplateMenu({ tools, disabled }: { tools: ComposeTemplateTools; disabled: boolean }) {
  const { t } = useText();
  const designName = (design: EmailTemplateDesign) => t(COMPOSE_DESIGN_NAMES[design]);
  const chosenKey = tools.chosen?.key ?? null;
  const actions: MenuAction[] = [
    { id: "template-none", title: t("mobile.emailCompose.templateNone"), state: chosenKey === null ? "on" : "off" },
    ...(tools.library.templates.length > 0
      ? [
          {
            id: "template-mine",
            title: t("mobile.emailCompose.templateMine"),
            displayInline: true,
            subactions: tools.library.templates.map((template) => ({
              id: `template:${template.id}`,
              title: template.name,
              state: chosenKey === template.id ? ("on" as const) : ("off" as const),
            })),
          },
        ]
      : []),
    {
      id: "template-designs",
      title: t("mobile.emailCompose.templateDesigns"),
      displayInline: true,
      subactions: EMAIL_TEMPLATE_DESIGNS.map((design) => ({
        id: designKey(design),
        title: designName(design),
        state: chosenKey === designKey(design) ? ("on" as const) : ("off" as const),
      })),
    },
    {
      id: "template-tools",
      title: "",
      displayInline: true,
      subactions: [{ id: "template-manage", title: t("mobile.emailCompose.templateManage"), image: "gearshape" }],
    },
  ];
  return (
    <ToolMenu
      icon={Palette}
      label={t("mobile.emailCompose.template")}
      disabled={disabled}
      actions={actions}
      onAction={(id) => {
        if (id === "template-none") tools.onTemplate(null, null);
        else if (id === "template-manage") tools.onManageTemplates();
        else {
          const design = designOfKey(id);
          if (design) {
            tools.onTemplate(designChoice(design), null);
            return;
          }
          const template = tools.library.templates.find((entry) => `template:${entry.id}` === id);
          if (template) tools.onTemplate(templateChoice(template), template);
        }
      }}
    />
  );
}

function SignatureMenu({ tools, disabled }: { tools: ComposeTemplateTools; disabled: boolean }) {
  const { t } = useText();
  const actions: MenuAction[] = [
    {
      id: "signature-none",
      title: t("mobile.emailCompose.signatureNone"),
      state: tools.signatureId === null ? "on" : "off",
    },
    ...(tools.library.signatures.length > 0
      ? [
          {
            id: "signature-mine",
            title: t("mobile.emailCompose.signatureMine"),
            displayInline: true,
            subactions: tools.library.signatures.map((signature) => ({
              id: `signature:${signature.id}`,
              title: signature.name,
              state: tools.signatureId === signature.id ? ("on" as const) : ("off" as const),
            })),
          },
        ]
      : []),
    {
      id: "signature-tools",
      title: "",
      displayInline: true,
      subactions: [{ id: "signature-manage", title: t("mobile.emailCompose.signatureManage"), image: "gearshape" }],
    },
  ];
  return (
    <ToolMenu
      icon={Signature}
      label={t("mobile.emailCompose.signature")}
      disabled={disabled}
      actions={actions}
      onAction={(id) => {
        if (id === "signature-none") tools.onSignature(null);
        else if (id === "signature-manage") tools.onManageSignatures();
        else {
          const signature = tools.library.signatures.find((entry) => `signature:${entry.id}` === id);
          if (signature) tools.onSignature(signature.id);
        }
      }}
    />
  );
}

function SuggestTool({ tools, disabled }: { tools: ComposeSuggestTools; disabled: boolean }) {
  const { t } = useText();
  if (tools.rewriting)
    return (
      <ToolButton icon={WandSparkles} label={t("mobile.emailCompose.rewriting")} disabled busy onPress={() => {}} />
    );
  if (!tools.hasText)
    return (
      <ToolButton
        icon={WandSparkles}
        label={t("mobile.emailCompose.suggest")}
        disabled={disabled}
        onPress={tools.onSuggest}
      />
    );
  const actions: MenuAction[] = [
    ...REWRITES.map((rewrite) => ({ id: rewrite.id, title: t(rewrite.label) })),
    {
      id: "rewrite-more",
      title: "",
      displayInline: true,
      subactions: [
        { id: "describe", title: t("mobile.emailCompose.describe"), image: "pencil" },
        ...(tools.canUndo
          ? [{ id: "undo", title: t("mobile.emailCompose.undoRewrite"), image: "arrow.uturn.backward" as const }]
          : []),
      ],
    },
  ];
  return (
    <ToolMenu
      icon={WandSparkles}
      label={t("mobile.emailCompose.improve")}
      disabled={disabled}
      actions={actions}
      onAction={(id) => {
        if (id === "describe") tools.onDescribe();
        else if (id === "undo") tools.onUndo();
        else {
          const rewrite = REWRITES.find((entry) => entry.id === id);
          if (rewrite) tools.onRewrite(rewrite.id);
        }
      }}
    />
  );
}

export function ComposeTools({
  files,
  templates,
  suggest,
  dictation,
  disabled,
  onCleanup,
}: {
  files: { onPhotos: () => void; onFiles: () => void } | null;
  templates: ComposeTemplateTools | null;
  suggest: ComposeSuggestTools | null;
  dictation: ComposeDictation | null;
  disabled: boolean;
  onCleanup: () => void;
}) {
  const { t } = useText();
  const liquidGlass = useLiquidGlass();
  const capsuleBackground = useThemeColor("default");
  const listening = dictation?.listening === true;
  const blocked = disabled || (dictation?.busy ?? false);
  const moreActions: MenuAction[] = [
    { id: "cleanup", title: t("mobile.emailCompose.cleanupTitle"), image: "gearshape" },
  ];
  return (
    <View style={{ height: GLASS_CAPSULE_HEIGHT }}>
      <View pointerEvents="none" className="absolute inset-0">
        <GlassCapsule liquidGlass={liquidGlass} fallbackBackground={capsuleBackground} height={GLASS_CAPSULE_HEIGHT} />
      </View>
      <View className="flex-1 flex-row items-center justify-around px-2">
        {files ? (
          <ToolMenu
            icon={Paperclip}
            label={t("mobile.emailCompose.attach")}
            disabled={blocked}
            actions={[
              { id: "photos", title: t("mobile.emailCompose.attachPhotos"), image: "photo" },
              { id: "files", title: t("mobile.emailCompose.attachFiles"), image: "doc" },
            ]}
            onAction={(id) => {
              if (id === "photos") files.onPhotos();
              if (id === "files") files.onFiles();
            }}
          />
        ) : null}
        {templates ? <TemplateMenu tools={templates} disabled={blocked} /> : null}
        {templates ? <SignatureMenu tools={templates} disabled={blocked} /> : null}
        {suggest ? <SuggestTool tools={suggest} disabled={blocked} /> : null}
        {dictation ? (
          <ToolButton
            icon={listening ? Square : Mic}
            label={
              listening
                ? t("mobile.emailCompose.stopDictation")
                : dictation.cleaning
                  ? t("mobile.emailCompose.cleaning")
                  : t("mobile.emailCompose.dictate")
            }
            disabled={disabled || (dictation.busy && !listening && !dictation.cleaning)}
            busy={dictation.cleaning || (dictation.busy && !listening)}
            onPress={dictation.toggle}
          />
        ) : null}
        <ToolMenu
          icon={Ellipsis}
          label={t("mobile.emailCompose.more")}
          disabled={false}
          actions={moreActions}
          onAction={(id) => {
            if (id === "cleanup") onCleanup();
          }}
        />
      </View>
    </View>
  );
}
