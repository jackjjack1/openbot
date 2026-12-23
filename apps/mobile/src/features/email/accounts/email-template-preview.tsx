import {
  SIGNATURE_CARD_STYLE as cardStyle,
  type EmailDesignPicture,
  type EmailDesignSignatureCard,
  emailTextLinks,
  renderEmailDesign,
  signatureCardAccent,
  signatureCardLogoSize,
  signatureCardParagraphs,
} from "@openbot/brand/email-designs";
import type { EmailSignatureCard, EmailTemplatePicture, EmailTemplateStyle } from "@openbot/contracts/ipc";
import { Image } from "expo-image";
import { Typography } from "heroui-native";
import { memo, type ReactNode, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { isAndroid } from "@/shared/lib/platform";
import { textDirection } from "@/shared/lib/text-direction";

const PAGE_ADDRESS = "about:blank";
const SETTLE_MS = 250;
const MIN_HEIGHT = 240;
const MAX_HEIGHT = 1_600;
const HEIGHT_REPORT = `(()=>{const root=document.documentElement;let last=-1,queued=false;const report=()=>{queued=false;const height=Math.ceil(root.getBoundingClientRect().height);if(height===last)return;last=height;window.ReactNativeWebView.postMessage(String(height));};const queue=()=>{if(queued)return;queued=true;requestAnimationFrame(report);};new ResizeObserver(queue).observe(root);report();})();true;`;

export function designPicture(picture: EmailTemplatePicture | null, uri: string | null): EmailDesignPicture | null {
  return picture && uri ? { src: uri, width: picture.width, height: picture.height } : null;
}

export interface PreviewCard {
  card: EmailSignatureCard;
  logoUri: string | null;
}

function designCard(preview: PreviewCard | null | undefined): EmailDesignSignatureCard | null {
  return preview ? { ...preview.card, logo: designPicture(preview.card.logo, preview.logoUri) } : null;
}

export function EmailTemplatePreview({
  style,
  subject,
  text,
  logoUri,
  pictureUri,
  card,
  label,
}: {
  style: EmailTemplateStyle;
  subject: string;
  text: string;
  logoUri: string | null;
  pictureUri: string | null;
  card?: PreviewCard | null;
  label: string;
}) {
  const html = useMemo(
    () =>
      renderEmailDesign({
        design: style.design,
        color: style.color,
        subject,
        text,
        logo: designPicture(style.logo, logoUri),
        picture: designPicture(style.picture, pictureUri),
        card: designCard(card),
      }).html,
    [style.design, style.color, style.logo, style.picture, subject, text, logoUri, pictureUri, card],
  );
  return <EmailHtmlPreview html={html} label={label} />;
}

function usePreviewValue(value: string) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (value === shown) return;
    const timer = setTimeout(() => setShown(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value, shown]);
  return shown;
}

function cardTextStyle({ size, line, color }: { size: number; line: number; color: string }) {
  return { fontSize: size, lineHeight: line, color };
}

const bodyStyle = cardTextStyle(cardStyle.body);
const detailStyle = cardTextStyle(cardStyle.detail);
const nameStyle = cardTextStyle(cardStyle.name);
const titleStyle = cardTextStyle(cardStyle.title);

function PreviewText({ value, style }: { value: string; style: typeof bodyStyle }) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of emailTextLinks(value)) {
    parts.push(value.slice(start, match.index));
    parts.push(
      <Typography.Paragraph key={match.index} className="underline" style={style}>
        {match[0]}
      </Typography.Paragraph>,
    );
    start = match.index + match[0].length;
  }
  parts.push(value.slice(start));
  return <Typography.Paragraph style={style}>{parts}</Typography.Paragraph>;
}

interface CardPreviewProps {
  text: string;
  card: PreviewCard;
  label: string;
}

export function EmailCardPreview({ text, card, label }: CardPreviewProps) {
  const shown = usePreviewValue(text);
  return <SignaturePreview text={shown} card={card} label={label} />;
}

const MAX_BODY_LINES = Math.ceil(MAX_HEIGHT / bodyStyle.lineHeight);

const SignaturePreview = memo(function SignaturePreview({ text, card, label }: CardPreviewProps) {
  const body = signatureCardParagraphs(text)
    .map((lines) => lines.join("\n"))
    .join("\n\n")
    .split("\n", MAX_BODY_LINES)
    .map((line) => line.trimStart().replace(/[ \t]+/gu, " "))
    .join("\n");
  const { fullName, jobTitle, lines, links, color } = card.card;
  const details = lines.filter((line) => line.trim() !== "").join("\n");
  const logo = designPicture(card.card.logo, card.logoUri);
  return (
    <View
      className="overflow-hidden rounded-grouped"
      accessibilityLabel={label}
      pointerEvents="none"
      style={{
        minHeight: MIN_HEIGHT,
        maxHeight: MAX_HEIGHT,
        backgroundColor: cardStyle.background,
        padding: cardStyle.padding,
        direction: textDirection(body || details || fullName),
        gap: bodyStyle.lineHeight,
      }}
    >
      {body ? <PreviewText value={body} style={bodyStyle} /> : null}
      <View
        style={{
          maxWidth: cardStyle.width,
          borderTopColor: cardStyle.rule,
          borderTopWidth: 1,
          paddingTop: cardStyle.padding,
        }}
      >
        {logo ? (
          <Image
            source={{ uri: logo.src }}
            cachePolicy="none"
            contentFit="contain"
            style={{ ...signatureCardLogoSize(logo), maxWidth: "100%", marginBottom: cardStyle.logoGap }}
          />
        ) : null}
        <View className="flex-row items-start" style={{ gap: cardStyle.gap }}>
          <View className="min-w-0 shrink">
            {details ? <PreviewText value={details} style={detailStyle} /> : null}
            {links.length > 0 ? (
              <Typography.Paragraph
                className="font-bold underline"
                style={[detailStyle, { color: signatureCardAccent(color) }]}
              >
                {links.map((link) => link.label).join("\n")}
              </Typography.Paragraph>
            ) : null}
          </View>
          <View className="min-w-0 shrink items-end">
            {fullName.trim() ? (
              <Typography.Paragraph className="text-right font-bold" style={nameStyle}>
                {fullName.trim()}
              </Typography.Paragraph>
            ) : null}
            {jobTitle.trim() ? (
              <Typography.Paragraph className="text-right" style={titleStyle}>
                {jobTitle.trim()}
              </Typography.Paragraph>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
});

function EmailHtmlPreview({ html, label }: { html: string; label: string }) {
  const shown = usePreviewValue(html);
  const [height, setHeight] = useState(MIN_HEIGHT);
  return (
    <View className="overflow-hidden rounded-grouped" style={{ height }} pointerEvents="none">
      <WebView
        source={{ html: shown, baseUrl: PAGE_ADDRESS }}
        originWhitelist={["*"]}
        incognito={!isAndroid}
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        allowsLinkPreview={false}
        contentInsetAdjustmentBehavior="never"
        scrollEnabled={false}
        javaScriptEnabled
        injectedJavaScript={HEIGHT_REPORT}
        onMessage={(event: { nativeEvent: { data: string } }) => {
          const next = Number(event.nativeEvent.data);
          if (Number.isFinite(next) && next > 0) setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, next)));
        }}
        onShouldStartLoadWithRequest={(request) =>
          request.url === PAGE_ADDRESS || request.url.startsWith(`${PAGE_ADDRESS}#`)
        }
        accessibilityLabel={label}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
