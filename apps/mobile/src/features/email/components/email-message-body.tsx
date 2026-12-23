import { renderEmailDesign } from "@openbot/brand/email-designs";
import { emailContentIdKey, emailMailtoLink, emailTextSegments } from "@openbot/brand/email-html";
import {
  EMAIL_LIMITS,
  type EmailMessage,
  type EmailTemplateStyle,
  emailInlinePictureType,
} from "@openbot/contracts/ipc";
import { base64ToBytes } from "@openbot/team-client/base64";
import * as Linking from "expo-linking";
import { router, useIsFocused } from "expo-router";
import { Skeleton, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { usePictureUri } from "@/features/email/accounts/email-pictures";
import { designPicture } from "@/features/email/accounts/email-template-preview";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { EmailStatusNote } from "@/features/email/components/email-status-note";
import { validAddresses } from "@/features/email/compose/model/compose-text";
import type { EmailMailbox } from "@/features/email/model/email-mailbox-store";
import { type EmailListItem, keyedParagraphs } from "@/features/email/model/email-model";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { lineDirectionStyle } from "@/shared/lib/text-direction";
import { typeScale } from "@/shared/lib/type-scale";
import { Image } from "@/shared/ui/icons";
import { emailReaderDocument, preparedEmailReaderDocument, showEmailPictures } from "./email-reader-document";
import { EmailReaderPreview, useEmailPreviewLifetime, useEmailReaderPreview } from "./email-reader-preview";

interface ReaderSize {
  height: number;
  remote: boolean;
}

interface PreparedReader {
  previewKey: symbol;
  source: string;
  title: string;
  html: string;
  size: ReaderSize | undefined;
}

const INBOX_PREVIEW_DELAY_MS = 350;
const INBOX_PREVIEW_HEIGHT = 680;
const preparedReaders = new WeakMap<EmailMessage, PreparedReader>();

export function EmailBodyPending() {
  const { t } = useText();
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(true), 400);
    return () => clearTimeout(timer);
  }, []);
  if (!delayed) return null;
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.email.thread.loading")}
      accessibilityState={{ busy: true }}
      className="gap-3 px-4 py-3"
    >
      <Skeleton className="h-3 w-3/4 rounded-full" />
      <Skeleton className="h-3 w-full rounded-full" />
      <Skeleton className="h-3 w-1/2 rounded-full" />
    </View>
  );
}

function openWebLink(url: string) {
  if (/^https?:\/\//iu.test(url)) void Linking.openURL(url).catch(() => undefined);
}

function PlainBody({ text }: { text: string }) {
  const accent = String(useThemeColor("accent"));
  return (
    <View className="gap-3">
      {keyedParagraphs(text).map((paragraph) => (
        <Typography.Paragraph
          key={paragraph.key}
          selectable
          style={[typeScale.body, lineDirectionStyle(paragraph.text)]}
        >
          {emailTextSegments(paragraph.text).map((segment) =>
            segment.kind === "text" ? (
              segment.text
            ) : (
              <Typography.Paragraph
                key={segment.start}
                accessibilityRole="link"
                onPress={() => openWebLink(segment.url)}
                style={[typeScale.body, { color: accent }]}
              >
                {segment.text}
              </Typography.Paragraph>
            ),
          )}
        </Typography.Paragraph>
      ))}
    </View>
  );
}

export interface EmailReaderAccount {
  files: boolean;
  templates: boolean;
  host: MobileEmailHost | null;
  serverId: string;
  accountId: string;
}

interface ReaderMessage extends EmailReaderAccount {
  message: EmailMessage;
}

function FormattedBody({
  message,
  source,
  serverId,
  accountId,
  host,
  files,
  onPreview,
}: ReaderMessage & { source: string; onPreview?: () => void }) {
  const { t } = useText();
  const muted = String(useThemeColor("muted"));
  const webView = useRef<WebView<object>>(null);
  const title = t("mobile.email.thread.content");
  const [initial] = useState(() => preparedReaders.get(message));
  const cached = initial?.source === source && initial.title === title ? initial : undefined;
  const prepared = useRef(cached);
  useEffect(() => {
    const current = prepared.current;
    if (current && current.source === message.html && current.title === title) preparedReaders.set(message, current);
  }, [message, title]);
  const prepare = source === message.html;
  const { readerSource, previewKey } = useMemo(
    () => ({
      readerSource: { html: cached?.html ?? emailReaderDocument(source, title, prepare), baseUrl: "about:blank" },
      previewKey: cached?.previewKey ?? Symbol(),
    }),
    [cached, source, title, prepare],
  );
  const lastSize = useRef<ReaderSize | undefined>(undefined);
  const [size, setSize] = useState<ReaderSize>();
  const layout = size ?? cached?.size;
  const [picturesFor, setPicturesFor] = useState<string>();
  const showPictures = picturesFor === source;
  const [failed, setFailed] = useState(false);
  const readerHeight = onPreview && size ? Math.min(size.height, INBOX_PREVIEW_HEIGHT) : size?.height;
  const { view, preview } = useEmailReaderPreview(
    previewKey,
    readerHeight,
    prepare && !showPictures && !failed && !message.inline?.length,
    onPreview,
  );
  useEffect(() => {
    if (showPictures) webView.current?.injectJavaScript(showEmailPictures(source));
  }, [showPictures, source]);
  const fallback = useCallback(() => {
    prepared.current = undefined;
    preparedReaders.delete(message);
    setFailed(true);
    onPreview?.();
  }, [message, onPreview]);
  useEffect(() => {
    if ((size && !onPreview) || failed) return;
    const timer = setTimeout(fallback, 15_000);
    return () => clearTimeout(timer);
  }, [size, failed, fallback, onPreview]);

  const fallbackText = failed || size?.height === 0 ? message.text.trim() : "";
  const canShowText =
    fallbackText !== "" &&
    fallbackText !== source &&
    !/<(?:!doctype|html|head|body|style|table|div|p)\b/iu.test(fallbackText);
  if (failed)
    return canShowText ? (
      <PlainBody text={message.text} />
    ) : (
      <EmailStatusNote body={t("mobile.email.page.loadFailed")} />
    );

  const onLink = (url: string) => {
    const mail = emailMailtoLink(url);
    if (!mail) return openWebLink(url);
    const to = validAddresses(mail.to).slice(0, EMAIL_LIMITS.sendRecipients).join(", ");
    const subject = mail.subject.replace(/[\r\n]/gu, " ").slice(0, EMAIL_LIMITS.subject);
    router.push({ pathname: "/email-compose", params: { serverId, accountId, mode: "new", to, subject } });
  };
  const onInline = async (contentId: string) => {
    if (!host || !files) return null;
    const part = message.inline?.find((entry) => emailContentIdKey(entry.contentId) === contentId);
    if (!part || part.size > EMAIL_LIMITS.inlinePictureBytes) return null;
    try {
      const file = await host.attachment({ accountId, ref: message.ref, part: part.part });
      if (file.base64.length > Math.ceil(EMAIL_LIMITS.inlinePictureBytes / 3) * 4) return null;
      const type = emailInlinePictureType(base64ToBytes(file.base64));
      return type ? `data:${type};base64,${file.base64}` : null;
    } catch {
      return null;
    }
  };
  const receive = (data: string) => {
    if (data === "failed") return fallback();
    if (data.startsWith("prepared:")) {
      if (!prepare || showPictures) return;
      const html = preparedEmailReaderDocument(data, title);
      if (html) {
        prepared.current = { source, title, html, size: lastSize.current, previewKey };
        preparedReaders.set(message, prepared.current);
      }
      return;
    }
    if (data.startsWith("link:")) return onPreview ? undefined : onLink(data.slice(5));
    if (data.startsWith("inline:")) {
      const id = data.slice(7);
      void onInline(id).then((uri) => {
        webView.current?.injectJavaScript(
          `window.openbotEmail?.receivePicture(${JSON.stringify(id)},${JSON.stringify(uri)});true;`,
        );
      });
      return;
    }
    const match = /^size:(-?\d+):([01])$/u.exec(data);
    if (!match) return;
    const height = Number(match[1]);
    const remote = match[2] === "1";
    if (height < 0 || height > 100_000) return fallback();
    if (onPreview && !height) return onPreview();
    const next = { height, remote };
    if (!showPictures && height > 0) {
      lastSize.current = next;
      if (prepared.current?.source === source && prepared.current.size?.height !== height) {
        prepared.current = { ...prepared.current, size: next };
        preparedReaders.set(message, prepared.current);
      }
    }
    setSize(next);
  };
  const showText = size?.height === 0;
  return (
    <>
      {layout?.remote && !showPictures ? (
        <Pressable
          accessibilityRole="button"
          disabled={!size}
          className="flex-row items-center gap-1.5 self-start rounded-full bg-control px-3 py-2"
          onPress={() => setPicturesFor(source)}
        >
          <Image size={16} color={muted} />
          <Typography.Paragraph className="font-medium text-muted" style={typeScale.caption}>
            {t("mobile.email.thread.showPictures")}
          </Typography.Paragraph>
        </Pressable>
      ) : null}
      {showText && canShowText ? <PlainBody text={message.text} /> : null}
      <View
        ref={view}
        collapsable={false}
        className="justify-center overflow-hidden rounded-xl"
        style={{ height: showText ? 1 : (readerHeight ?? layout?.height ?? 80) }}
      >
        <WebView
          ref={webView}
          source={readerSource}
          accessibilityLabel={title}
          originWhitelist={["*"]}
          style={{ flex: 1, opacity: layout?.height ? 1 : 0, backgroundColor: "transparent" }}
          scrollEnabled={false}
          bounces={false}
          textZoom={100}
          setBuiltInZoomControls={false}
          contentInsetAdjustmentBehavior="never"
          incognito={!isAndroid}
          thirdPartyCookiesEnabled={false}
          domStorageEnabled={false}
          allowsLinkPreview={false}
          dataDetectorTypes="none"
          onShouldStartLoadWithRequest={({ url }) => url === "about:blank" || url === "about:srcdoc"}
          onMessage={({ nativeEvent }) => receive(nativeEvent.data)}
          onError={fallback}
          onRenderProcessGone={fallback}
          onContentProcessDidTerminate={fallback}
        />
        {preview ? <EmailReaderPreview {...preview} /> : null}
        {!layout && !onPreview ? (
          <View className="absolute inset-0">
            <EmailBodyPending />
          </View>
        ) : null}
      </View>
    </>
  );
}

function TemplateBody({ template, ...reader }: ReaderMessage & { template: EmailTemplateStyle }) {
  const { message, serverId, host } = reader;
  const logo = usePictureUri(serverId, reader.templates ? host : null, template.logo);
  const picture = usePictureUri(serverId, reader.templates ? host : null, template.picture);
  const source = useMemo(
    () =>
      renderEmailDesign({
        design: template.design,
        color: template.color,
        subject: message.subject,
        text: message.text,
        logo: designPicture(template.logo, logo),
        picture: designPicture(template.picture, picture),
      }).html,
    [template, message.subject, message.text, logo, picture],
  );
  return <FormattedBody {...reader} source={source} />;
}

export const EmailMessageBody = memo(function EmailMessageBody(reader: ReaderMessage) {
  const { message } = reader;
  if (message.html) return <FormattedBody {...reader} source={message.html} />;
  if (message.template) return <TemplateBody {...reader} template={message.template} />;
  return <PlainBody text={message.text} />;
});

export function EmailInboxPreview({
  mailbox,
  serverId,
  first,
}: {
  mailbox: EmailMailbox;
  serverId: string;
  first: EmailListItem | undefined;
}) {
  useEmailPreviewLifetime();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<EmailMessage>();
  const finish = useCallback(() => setMessage(undefined), []);
  useEffect(() => {
    if (!focused || !first || first.refs.length !== 1 || mailbox.cachedMessages(first)) return;
    let active = true;
    const timer = setTimeout(async () => {
      const messages = await mailbox.prefetchThread(first);
      const candidate = messages?.[0];
      if (!active || !isIOS || !candidate?.html || candidate.inline?.length || candidate.draft) return;
      if (mailbox.cachedMessages(first) === messages) setMessage(candidate);
    }, INBOX_PREVIEW_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
      finish();
    };
  }, [focused, first, mailbox, finish]);
  if (!focused || !first || !message?.html || mailbox.cachedMessages(first)?.[0] !== message) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute top-0 mx-4 px-3.5 opacity-0"
      style={{ left: insets.left, right: insets.right }}
    >
      <FormattedBody
        message={message}
        source={message.html}
        serverId={serverId}
        accountId={first.accountId}
        files={false}
        templates={false}
        host={null}
        onPreview={finish}
      />
    </View>
  );
}
