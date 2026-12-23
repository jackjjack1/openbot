import type { EmailPerson, EmailTag } from "@openbot/contracts/ipc";
import { Image } from "expo-image";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { emailHueColor, hueOf, initials, senderName } from "@/features/email/model/email-model";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";
import { Folder, X } from "@/shared/ui/icons";

export function HueDot({ hue, size = 10 }: { hue: number; size?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: emailHueColor(hue) }}
    />
  );
}

export function FolderGlyph({ icon, size = 20 }: { icon: string | null; size?: number }) {
  const accent = String(useThemeColor("accent"));
  return (
    <View
      className="items-center justify-center"
      style={{ width: size + 4, height: size + 4 }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {icon ? (
        <Typography.Paragraph style={{ fontSize: size - 2, lineHeight: size + 4 }}>{icon}</Typography.Paragraph>
      ) : (
        <Folder size={size} color={accent} />
      )}
    </View>
  );
}

export function SenderAvatar({ person, size = 36 }: { person: EmailPerson; size?: number }) {
  const name = senderName(person);
  const hue = hueOf(person.address.toLowerCase());
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: emailHueColor(hue, 0.9, 0.06) }}
    >
      <Typography.Paragraph
        className="font-semibold"
        style={{ fontSize: size * 0.38, lineHeight: size * 0.5, color: emailHueColor(hue, 0.42, 0.12) }}
      >
        {initials(name) || "?"}
      </Typography.Paragraph>
    </View>
  );
}

const failedPictures = new Set<string>();
const PICTURE_TRANSITION = { duration: 160, skipOnCacheHit: "all" } as const;

export function SenderPicture({
  person,
  pictures,
  size = 36,
}: {
  person: EmailPerson;
  pictures: readonly string[];
  size?: number;
}) {
  const canvas = String(useCSSVariable("--openbot-email-canvas"));
  const [, setFailures] = useState(0);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const uri = pictures.find((candidate) => !failedPictures.has(candidate));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      <SenderAvatar person={person} size={size} />
      {uri ? (
        <Image
          source={{ uri }}
          recyclingKey={uri}
          cachePolicy="memory-disk"
          contentFit="cover"
          transition={PICTURE_TRANSITION}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: size / 2, backgroundColor: loadedUri === uri ? canvas : "transparent" },
          ]}
          onLoad={() => setLoadedUri(uri)}
          onError={() => {
            failedPictures.add(uri);
            setFailures((count) => count + 1);
          }}
        />
      ) : null}
    </View>
  );
}

export function TagChip({ tag, onRemove }: { tag: EmailTag; onRemove?: () => void }) {
  const { t } = useText();
  const { theme } = useUniwind();
  const tint = theme === "dark" ? emailHueColor(tag.hue, 0.84, 0.1) : emailHueColor(tag.hue, 0.5, 0.14);
  const body = (
    <View
      className="flex-row items-center gap-1 self-start rounded-full px-2 py-0.5"
      style={{ backgroundColor: `${emailHueColor(tag.hue)}2e` }}
    >
      <HueDot hue={tag.hue} size={6} />
      <Typography.Paragraph className="font-medium" numberOfLines={1} style={[typeScale.small, { color: tint }]}>
        {tag.name}
      </Typography.Paragraph>
      {onRemove ? <X size={12} color={tint} /> : null}
    </View>
  );
  if (!onRemove) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.email.tags.remove", { name: tag.name })}
      hitSlop={6}
      onPress={onRemove}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {body}
    </Pressable>
  );
}
