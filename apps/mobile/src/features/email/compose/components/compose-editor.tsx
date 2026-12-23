import {
  canSendFromEmailAddress,
  EMAIL_LIMITS,
  type EmailAccount,
  type EmailRewrite,
  type EmailSendInput,
  type EmailSignatureCard,
  type EmailSignatureCardEntry,
  type EmailSuggestedReply,
  type EmailSuggestInput,
  emailDomainOf,
} from "@openbot/contracts/ipc";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useIsFocused } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { Button, TextArea, Typography, useToast } from "heroui-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, type TextInputInstance, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { LinearTransition, useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { usePictureUri } from "@/features/email/accounts/email-pictures";
import { EmailCardPreview, EmailTemplatePreview } from "@/features/email/accounts/email-template-preview";
import { useEmailAccess } from "@/features/email/hooks/use-email-access";
import { useEmailHost } from "@/features/email/hooks/use-email-host";
import { refreshEmailOverview, useEmailOverview } from "@/features/email/hooks/use-email-overview";
import { useEmailTemplates } from "@/features/email/hooks/use-email-templates";
import { nextSendId, startFlight, type WindowRect } from "@/features/email/model/send-status";
import { GLASS_CAPSULE_HEIGHT } from "@/shared/components/glass-capsule";
import { SheetCloseAction } from "@/shared/components/sheet-close-action";
import { SheetScrollView } from "@/shared/components/sheet-scroll-view";
import { haptics } from "@/shared/lib/haptics";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { useComposeDictation } from "../hooks/use-compose-dictation";
import { useComposeFiles } from "../hooks/use-compose-files";
import { useOpenFocus } from "../hooks/use-open-focus";
import { otherAddress } from "../model/compose-reply";
import { reopenCompose } from "../model/compose-restore";
import type { ComposeSnapshot, ComposeSource } from "../model/compose-state";
import { COMPOSE_DESIGN_NAMES, type ComposeTemplate, chosenTemplateName } from "../model/compose-templates";
import {
  addressList,
  bodyBeforeSignature,
  defaultSignatureId,
  endsWithSignature,
  isAddressList,
  recipientCount,
  replacedSignature,
  resignedText,
  signatureTail,
  signatureText,
  validAddresses,
  withoutSignature,
  withRecipients,
  withSignature,
} from "../model/compose-text";
import { useDictationCleanup } from "../model/dictation-cleanup";
import {
  createDraftSaver,
  type DraftContent,
  type DraftSaver,
  type DraftStatus,
  draftContentKey,
} from "../model/draft-saver";
import { queueEmailSend } from "../model/send-queue";
import { useComposeBridge } from "./compose-bridge";
import { ComposeFields } from "./compose-fields";
import { ComposeFileList } from "./compose-file-list";
import { ComposeSendAction } from "./compose-send-action";
import { ComposeTools } from "./compose-tools";
import { ComposeWrap } from "./compose-wrap";

interface Rewritten {
  before: string;
  after: string;
}

const STATUS_KEYS = {
  saving: "mobile.emailCompose.saving",
  saved: "mobile.emailCompose.saved",
  failed: "mobile.emailCompose.saveFailed",
} as const;

const NO_ACCOUNTS: EmailAccount[] = [];

type ComposePage = "templates" | "signatures" | "cleanup" | "suggestions" | "rewrite";

function openComposePage(page: ComposePage, serverId: string): void {
  if (page === "templates") router.push({ pathname: "/email-compose/templates", params: { serverId } });
  else if (page === "signatures") router.push({ pathname: "/email-compose/signatures", params: { serverId } });
  else if (page === "cleanup") router.push({ pathname: "/email-compose/dictation-cleanup", params: { serverId } });
  else if (page === "suggestions") router.push({ pathname: "/email-compose/suggestions", params: { serverId } });
  else router.push({ pathname: "/email-compose/rewrite", params: { serverId } });
}

function signedCardOf(
  cards: readonly EmailSignatureCardEntry[],
  signatureId: string | null,
  signed: boolean,
): EmailSignatureCard | null {
  if (!signed || signatureId === null) return null;
  return cards.find((entry) => entry.signatureId === signatureId)?.card ?? null;
}

function titleKey(source: ComposeSource) {
  if (source.mode === "draft") return "mobile.emailCompose.draftTitle" as const;
  return source.mode === "new" ? ("mobile.emailCompose.title" as const) : ("mobile.emailCompose.replyTitle" as const);
}

const TOOLBAR_KEYBOARD_GAP = 8;
const FRAMELESS = { boxShadow: "none" } as const;
const FIELDS_TRANSITION = LinearTransition.duration(200);
const REVEAL_MS = 260;

export function ComposeEditor({
  source,
  opened,
  reopened,
}: {
  source: ComposeSource;
  opened: boolean;
  reopened: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const keyboardGap = isAndroid ? insets.bottom + 8 : Math.max(insets.bottom - 8, 12);
  const toolbarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, Math.abs(keyboardHeight.get()) + TOOLBAR_KEYBOARD_GAP - keyboardGap) }],
  }));
  const { t, errorMessage } = useText();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const queryScope = useQueryScope();
  const serverId = source.serverId;
  const host = useEmailHost(serverId);
  const access = useEmailAccess(serverId);
  const overview = useEmailOverview(serverId);
  const { library, signatureCards } = useEmailTemplates(serverId);
  const bridge = useComposeBridge();
  const isFocused = useIsFocused();
  const initial = source.initial;
  const accounts = overview.data?.accounts ?? NO_ACCOUNTS;
  const templatesOn = access.templates;
  const compose = source.mode === "new" || source.mode === "draft";

  const [accountId, setAccountId] = useState(initial.accountId);
  const [from, setFrom] = useState(initial.from);
  const [other, setOther] = useState(initial.other);
  const [to, setTo] = useState(initial.to);
  const [cc, setCc] = useState(initial.cc);
  const [ccShown, setCcShown] = useState(initial.ccShown);
  const [bcc, setBcc] = useState(initial.bcc);
  const [bccShown, setBccShown] = useState(initial.bccShown);
  const [checked, setChecked] = useState(false);
  const [previewShown, setPreviewShown] = useState(true);
  const [revealingCopies, setRevealingCopies] = useState(false);
  const [wrapping, setWrapping] = useState<{ recipient: string; subject: string } | null>(null);
  const [handedOver, setHandedOver] = useState(false);
  const queuedSend = useRef<((rect: WindowRect | null) => void) | null>(null);
  const reducedMotion = useReducedMotion();
  const toInput = useRef<TextInputInstance>(null);
  const bodyInput = useRef<TextInputInstance>(null);
  const [subject, setSubject] = useState(initial.subject);
  const [template, setTemplate] = useState<ComposeTemplate | null>(initial.template);
  const [picked, setPicked] = useState(initial.signatureId);
  const [undo, setUndo] = useState<Rewritten[]>([]);
  const [rewriting, setRewriting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [status, setStatus] = useState<DraftStatus | null>(null);

  const account = accounts.find((entry) => entry.id === accountId);
  const fromAccounts = source.fixedAccount ? (account ? [account] : NO_ACCOUNTS) : accounts;
  const signatureId = !templatesOn
    ? null
    : picked === undefined
      ? defaultSignatureId(library, accountId)
      : library.signatures.some((entry) => entry.id === picked)
        ? picked
        : null;
  const signature = signatureText(library, signatureId);
  const signatureRef = useRef(signature);
  signatureRef.current = signature;

  const [text, setTextState] = useState(() => (initial.text === "" ? withSignature("", signature) : initial.text));
  const textRef = useRef(text);
  const shownSignature = useRef(signature);
  const blankText = useRef(withSignature("", signature));
  const filledText = useRef<string | null>(null);
  const filledSubject = useRef<string | null>(null);
  const mounted = useRef(true);
  const leaving = useRef(false);

  const setText = useCallback((next: string) => {
    textRef.current = next;
    setTextState(next);
  }, []);
  const setBody = useCallback(
    (next: string) => setText(`${next}${signatureTail(textRef.current, signatureRef.current)}`),
    [setText],
  );
  const isBlank = () => {
    const current = textRef.current;
    return current === "" || current === blankText.current || current === filledText.current;
  };
  const applySignature = (next: string, force: boolean) => {
    if (next === shownSignature.current) return;
    const current = textRef.current;
    const before = shownSignature.current;
    const resigned = resignedText(current, before, next, isBlank());
    const updated = resigned ?? (force ? replacedSignature(current, next) : null);
    filledText.current = filledText.current === null ? null : resignedText(filledText.current, before, next, true);
    blankText.current = withSignature("", next);
    shownSignature.current = next;
    if (updated !== null) setText(updated);
  };
  const applySignatureRef = useRef(applySignature);
  applySignatureRef.current = applySignature;
  useEffect(() => {
    applySignatureRef.current(signature, false);
  }, [signature]);

  const body = withoutSignature(text, signature);
  const catchAllAccount = account?.catchAll ? account : fromAccounts.find((entry) => entry.catchAll);
  const sender = other === null ? from : account ? otherAddress(account, other) : "";
  const senderValid = account !== undefined && canSendFromEmailAddress(account, sender);
  const toList = addressList(to);
  const ccList = ccShown ? addressList(cc) : [];
  const bccList = access.bcc && bccShown ? addressList(bcc) : [];
  const toValid = isAddressList(to);
  const ccValid = !ccShown || cc.trim() === "" || isAddressList(cc);
  const bccValid = bccList.length === 0 || isAddressList(bcc);
  const tooMany = recipientCount([toList, ccList, bccList]) > EMAIL_LIMITS.sendRecipients;
  const replyingAll =
    ccShown &&
    source.replyAll.length > 0 &&
    source.replyAll.every((address) => ccList.some((entry) => entry.toLowerCase() === address.toLowerCase()));

  const files = useComposeFiles(host, initial.attachments);
  const hasAttachments = files.attached.length > 0;
  const draftOmitsAttachments = hasAttachments || files.uploads.length > 0;
  const dictation = useComposeDictation({
    host,
    enabled: isFocused && host !== null && source.editable,
    focused: isFocused,
    body,
    onBody: setBody,
  });
  const busy = closing || dictation.busy || rewriting;
  const hasContent = body.trim().length > 0 || hasAttachments;
  const canSend =
    host !== null &&
    account !== undefined &&
    source.editable &&
    hasContent &&
    toList.length > 0 &&
    !files.busy &&
    !busy;
  const addressesValid = toValid && ccValid && bccValid && !tooMany && senderValid;

  const drafts = access.drafts && source.editable;
  const saverRef = useRef<DraftSaver | null>(null);
  if (saverRef.current === null && host && drafts) {
    const saver = createDraftSaver(host, null, (next) => {
      if (mounted.current) setStatus(next);
    });
    if (source.savedDraft) saver.adopt(source.savedDraft);
    saverRef.current = saver;
  }

  const draftText = text === blankText.current ? "" : text;
  const draftContent = (): DraftContent | null => {
    if (!account) return null;
    const content: DraftContent = {
      accountId: account.id,
      from: senderValid ? sender : account.address,
      to: validAddresses(toList),
      cc: validAddresses(ccList),
      bcc: validAddresses(bccList),
      subject: subject.trim(),
      text: draftText,
      replyTo: source.replyTo,
    };
    if (!compose) return draftText.trim() === "" ? null : content;
    const empty =
      content.to.length === 0 &&
      content.cc.length === 0 &&
      content.bcc.length === 0 &&
      content.subject === "" &&
      draftText.trim() === "";
    return empty ? null : content;
  };
  const content = draftContent();
  const contentKey = draftContentKey(content);
  const savedKey = useRef<string | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  useEffect(() => {
    if (savedKey.current === null) {
      savedKey.current = contentKey;
      return;
    }
    if (!drafts || !account || savedKey.current === contentKey || leaving.current) return;
    savedKey.current = contentKey;
    saverRef.current?.save(contentRef.current);
  }, [contentKey, drafts, account]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!leaving.current) void saverRef.current?.flush();
      saverRef.current?.mute();
    };
  }, []);

  const typed =
    body.trim() !== "" ||
    cc.trim() !== "" ||
    bcc.trim() !== "" ||
    (compose && (to.trim() !== "" || subject.trim() !== ""));
  const openedKey = useRef(contentKey);
  const changed = reopened || contentKey !== openedKey.current;
  const unsaved = source.editable && (hasAttachments || files.busy || (typed && (!drafts || changed)));
  const [released, setReleased] = useState(false);
  const stopEditing = () => {
    leaving.current = true;
    if (dictation.listening) dictation.stop();
  };
  const discardEmail = () => {
    stopEditing();
    saverRef.current?.discard();
  };
  const keepDraft = async (leave: () => void) => {
    const latest = contentRef.current;
    const saver = saverRef.current;
    if (!latest || !saver) return;
    setClosing(true);
    if (dictation.listening) dictation.stop();
    saver.save(latest);
    const ok = await saver.flush();
    if (!mounted.current) return;
    setClosing(false);
    if (!ok) {
      toast.show({ variant: "danger", label: t("mobile.emailCompose.saveFailed") });
      return;
    }
    if (draftContentKey(contentRef.current) !== draftContentKey(latest)) return;
    stopEditing();
    leave();
  };
  const askToLeave = (leave: () => void) => {
    void haptics.notification("warning");
    const cancel = { text: t("common.cancel"), style: "cancel" as const };
    const discardButton = {
      text: t("mobile.emailCompose.discard"),
      style: "destructive" as const,
      onPress: () => {
        discardEmail();
        leave();
      },
    };
    if (!drafts || !contentRef.current || !saverRef.current) {
      Alert.alert(t("mobile.emailCompose.discardTitle"), t("mobile.emailCompose.discardBody"), [cancel, discardButton]);
      return;
    }
    const saveButton = {
      text: t(draftOmitsAttachments ? "mobile.emailCompose.saveWithoutAttachments" : "mobile.emailCompose.saveDraft"),
      onPress: () => void keepDraft(leave),
    };
    Alert.alert(
      t("mobile.emailCompose.saveDraftTitle"),
      t("mobile.emailCompose.saveDraftBody"),
      isAndroid ? [cancel, discardButton, saveButton] : [saveButton, discardButton, cancel],
    );
  };
  usePreventRemove(unsaved && !released, ({ repeat }) => {
    if (queuedSend.current || closing) return;
    const leave = () => {
      setReleased(true);
      repeat();
    };
    if (leaving.current) leave();
    else askToLeave(leave);
  });

  const suggestCache = useRef(new Map<string, readonly EmailSuggestedReply[]>());
  const canSuggest = access.suggest && source.threadRefs.length > 0 && host !== null && account !== undefined;
  const suggest = async (
    request: { instruction: string; draft: string; rewrite: EmailRewrite | null },
    fresh: boolean,
  ): Promise<readonly EmailSuggestedReply[]> => {
    if (!host || !account) throw new Error(t("mobile.emailCompose.unavailable"));
    const choice = useDictationCleanup.getState().choice;
    const input: EmailSuggestInput = {
      accountId: account.id,
      refs: source.threadRefs,
      from: senderValid ? sender : account.address,
      instruction: request.instruction,
      draft: request.draft,
      rewrite: request.rewrite,
      provider: choice?.provider ?? null,
      model: choice?.model ?? null,
    };
    const key = JSON.stringify(input);
    const saved = suggestCache.current.get(key);
    if (saved && !fresh) return saved;
    const result = await host.suggest(input);
    suggestCache.current.set(key, result.replies);
    return result.replies;
  };
  const rewriteBody = async (rewrite: EmailRewrite, instruction: string) => {
    const before = withoutSignature(textRef.current, signatureRef.current);
    if (before.trim() === "" || before.length > EMAIL_LIMITS.dictation) return;
    setRewriting(true);
    try {
      const replies = await suggest({ instruction, draft: before, rewrite }, true);
      const after = replies[0]?.text;
      if (after === undefined) throw new Error(t("error.email.noReply"));
      if (!mounted.current || withoutSignature(textRef.current, signatureRef.current) !== before) return;
      if (after.trim() === before.trim()) return;
      setUndo((list) => [...list, { before, after }]);
      setBody(after);
    } finally {
      if (mounted.current) setRewriting(false);
    }
  };
  const rewriteFromMenu = (rewrite: EmailRewrite) => {
    rewriteBody(rewrite, "").catch((error: unknown) => {
      void haptics.notification("error");
      toast.show({
        variant: "danger",
        label: t("mobile.emailCompose.suggestFailed"),
        description: errorMessage(error, t("mobile.emailCompose.suggestFailed")),
      });
    });
  };
  const lastRewrite = undo.at(-1);
  const canUndo = lastRewrite !== undefined && lastRewrite.after === body;

  const bridgeValue = {
    serverId,
    hasText: () => withoutSignature(textRef.current, signatureRef.current).trim().length > 0,
    suggest: (request: { instruction: string; fresh: boolean }) =>
      suggest({ instruction: request.instruction, draft: "", rewrite: null }, request.fresh),
    pickReply: setBody,
    rewrite: (instruction: string) => rewriteBody("custom", instruction),
  };
  const bridgeRef = useRef(bridgeValue);
  bridgeRef.current = bridgeValue;
  useEffect(() => {
    bridge.current = {
      serverId,
      hasText: () => bridgeRef.current.hasText(),
      suggest: (request) => bridgeRef.current.suggest(request),
      pickReply: (reply) => bridgeRef.current.pickReply(reply),
      rewrite: (instruction) => bridgeRef.current.rewrite(instruction),
    };
    return () => {
      bridge.current = null;
    };
  }, [bridge, serverId]);

  const pickTemplate = (choice: ComposeTemplate | null, filled: { subject: string; text: string } | null) => {
    setTemplate(choice);
    if (!filled) return;
    if (filled.text.trim() !== "" && isBlank()) {
      const next = withSignature(filled.text, signatureRef.current);
      setText(next);
      filledText.current = next;
    }
    if (compose && filled.subject.trim() !== "" && (subject.trim() === "" || subject === filledSubject.current)) {
      setSubject(filled.subject);
      filledSubject.current = filled.subject;
    }
  };
  const pickSignature = (id: string | null) => {
    setPicked(id);
    applySignature(signatureText(library, id), true);
  };

  const send = () => {
    if (!canSend || !host || !account) return;
    if (!addressesValid) {
      setChecked(true);
      void haptics.notification("error");
      return;
    }
    const attachments = files.take();
    const input: EmailSendInput = {
      accountId: account.id,
      from: sender,
      to: toList,
      cc: ccList,
      ...(bccList.length > 0 ? { bcc: bccList } : {}),
      subject: subject.trim(),
      text,
      replyTo: source.replyTo,
      ...(attachments.length > 0 ? { attachments: attachments.map((file) => file.id) } : {}),
      ...(templatesOn && template ? { template: template.style } : {}),
      ...(signedCard && signatureId ? { signature: signatureId } : {}),
    };
    const snapshot: ComposeSnapshot = {
      accountId: account.id,
      from,
      other,
      to,
      cc,
      ccShown,
      bcc,
      bccShown,
      subject,
      text,
      template,
      signatureId: picked,
      attachments,
    };
    const draft = saverRef.current?.detach() ?? Promise.resolve(null);
    leaving.current = true;
    const id = nextSendId();
    const recipient = toList[0] ?? "";
    const dispatch = (rect: WindowRect | null) => {
      if (rect) startFlight({ id, serverId, from: rect, recipient, subject: input.subject });
      queueEmailSend({
        id,
        serverId,
        host,
        input,
        draft,
        toast,
        onSent: () => void refreshEmailOverview(queryClient, queryScope, serverId),
        restore: (saved) => reopenCompose({ ...source, savedDraft: saved, initial: snapshot }),
      });
      router.back();
    };
    if (dictation.listening) dictation.stop();
    if (reducedMotion) {
      dispatch(null);
      return;
    }
    Keyboard.dismiss();
    queuedSend.current = dispatch;
    setWrapping({ recipient, subject: input.subject });
  };
  const wrapped = (rect: WindowRect | null) => {
    const dispatch = queuedSend.current;
    queuedSend.current = null;
    if (!dispatch) return;
    setHandedOver(true);
    dispatch(rect);
  };

  const pickFrom = (entry: EmailAccount, address: string) => {
    setAccountId(entry.id);
    setFrom(address);
    setOther(null);
  };
  const changeOther = (next: string | null) => {
    if (next !== null && catchAllAccount && catchAllAccount.id !== accountId) setAccountId(catchAllAccount.id);
    setOther(next);
  };
  useEffect(() => {
    if (!revealingCopies) return;
    const settle = setTimeout(() => setRevealingCopies(false), REVEAL_MS);
    return () => clearTimeout(settle);
  }, [revealingCopies]);
  const showCopies = () => {
    const show = () => {
      setCcShown(true);
      if (access.bcc) setBccShown(true);
    };
    if (reducedMotion) {
      show();
      return;
    }
    setRevealingCopies(true);
    requestAnimationFrame(show);
  };
  const toggleReplyAll = () => {
    const next = replyingAll
      ? ccList.filter((entry) => !source.replyAll.some((address) => entry.toLowerCase() === address.toLowerCase()))
      : withRecipients(ccList, source.replyAll);
    setCc(next.join(", "));
    setCcShown(next.length > 0);
  };

  const designName = (design: keyof typeof COMPOSE_DESIGN_NAMES) => t(COMPOSE_DESIGN_NAMES[design]);
  const templateName = templatesOn ? chosenTemplateName(library, template, designName) : null;
  const signatureName = library.signatures.find((entry) => entry.id === signatureId)?.name ?? null;
  const errors = checked
    ? [
        other !== null && !senderValid && account
          ? t("mobile.emailCompose.otherInvalid", { domain: emailDomainOf(account.address) })
          : null,
        !toValid || !ccValid || !bccValid ? t("mobile.emailCompose.invalidAddresses") : null,
        tooMany ? t("mobile.emailCompose.tooManyRecipients", { limit: EMAIL_LIMITS.sendRecipients }) : null,
      ].filter((error) => error !== null)
    : [];
  const edited = (apply: (value: string) => void) => (value: string) => {
    setChecked(false);
    apply(value);
  };
  useOpenFocus(opened && !reopened, () => {
    if (!source.editable) return null;
    if (compose && initial.to.trim() === "") return toInput.current ? { input: toInput.current, caret: null } : null;
    return bodyInput.current
      ? { input: bodyInput.current, caret: bodyBeforeSignature(textRef.current).trimEnd().length }
      : null;
  });
  const previewStyle = templatesOn && template ? template.style : null;
  const logoUri = usePictureUri(serverId, host, previewStyle?.logo ?? null);
  const pictureUri = usePictureUri(serverId, host, previewStyle?.picture ?? null);
  const signedCard = signedCardOf(signatureCards, signatureId, endsWithSignature(text, signature));
  const cardLogoUri = usePictureUri(serverId, host, signedCard?.logo ?? null);
  const previewCard = useMemo(
    () => (signedCard ? { card: signedCard, logoUri: cardLogoUri } : null),
    [signedCard, cardLogoUri],
  );
  const statusText = dictation.listening
    ? t("mobile.emailCompose.listening")
    : dictation.cleaning
      ? t("mobile.emailCompose.cleaning")
      : rewriting
        ? t("mobile.emailCompose.rewriting")
        : status && drafts
          ? t(
              status === "saved" && draftOmitsAttachments
                ? "mobile.emailCompose.savedWithoutAttachments"
                : STATUS_KEYS[status],
            )
          : null;
  const pushPage = (page: ComposePage) => openComposePage(page, serverId);
  const toolbarClearance = source.editable ? keyboardGap + GLASS_CAPSULE_HEIGHT : insets.bottom;

  return (
    <View className="flex-1">
      <SheetScrollView
        contentContainerClassName="gap-4 px-4 pb-5 pt-5"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        <Stack.Screen options={{ title: t(titleKey(source)) }} />
        <SheetCloseAction
          onPress={() => {
            if (wrapping || closing) return;
            void haptics.impact("soft");
            router.back();
          }}
        />
        <ComposeSendAction canSend={canSend && wrapping === null} onSend={send} />
        {!source.editable ? (
          <Typography.Paragraph className="px-1 text-grouped-secondary">
            {t("mobile.emailCompose.notEditable")}
          </Typography.Paragraph>
        ) : null}
        <ComposeFields
          accounts={fromAccounts}
          account={account}
          from={from}
          other={other}
          to={to}
          cc={cc}
          ccShown={ccShown}
          subject={subject}
          replyAll={source.replyAll}
          replyingAll={replyingAll}
          bcc={access.bcc ? bcc : null}
          bccShown={bccShown}
          editable={source.editable && !busy}
          toInput={toInput}
          onFrom={(entry, address) => {
            setChecked(false);
            pickFrom(entry, address);
          }}
          onOther={(next) => {
            setChecked(false);
            changeOther(next);
          }}
          onTo={edited(setTo)}
          onCc={edited(setCc)}
          onBcc={edited(setBcc)}
          onShowCopies={showCopies}
          onReplyAll={toggleReplyAll}
          onSubject={setSubject}
        />
        <Animated.View layout={revealingCopies ? FIELDS_TRANSITION : undefined} className="gap-4">
          {errors.map((error) => (
            <Typography.Paragraph
              key={error}
              type="body-xs"
              accessibilityRole="alert"
              className="px-1 text-danger-text"
            >
              {error}
            </Typography.Paragraph>
          ))}
          {templateName !== null || signatureName !== null ? (
            <Typography type="body-xs" className="px-1 text-grouped-secondary">
              {t("mobile.emailCompose.styleLine", {
                template: templateName ?? t("mobile.emailCompose.templateNone"),
                signature: signatureName ?? t("mobile.emailCompose.signatureNone"),
              })}
            </Typography>
          ) : null}
          <TextArea
            ref={bodyInput}
            accessibilityLabel={t("mobile.emailCompose.message")}
            placeholder={t("mobile.emailCompose.placeholder")}
            value={text}
            editable={source.editable && !busy}
            maxLength={EMAIL_LIMITS.text}
            variant="primary"
            background={null}
            style={FRAMELESS}
            className="min-h-56 rounded-2xl border-0 bg-grouped px-4 py-3 font-sans text-body shadow-none android:[elevation:0] ios:outline-transparent ios:focus:outline-transparent"
            onChangeText={setText}
          />
          {previewStyle || previewCard ? (
            <View className="gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="self-start px-1"
                accessibilityState={{ expanded: previewShown }}
                onPress={() => {
                  void haptics.selection();
                  setPreviewShown((shown) => !shown);
                }}
              >
                <Button.Label>
                  {previewShown ? t("mobile.emailCompose.previewHide") : t("mobile.emailCompose.previewShow")}
                </Button.Label>
              </Button>
              {previewShown && previewStyle ? (
                <EmailTemplatePreview
                  style={previewStyle}
                  subject={subject}
                  text={text}
                  logoUri={logoUri}
                  pictureUri={pictureUri}
                  card={previewCard}
                  label={t("mobile.emailCompose.preview")}
                />
              ) : previewShown && previewCard ? (
                <EmailCardPreview text={text} card={previewCard} label={t("mobile.emailCompose.preview")} />
              ) : null}
            </View>
          ) : null}
          <ComposeFileList attached={files.attached} uploads={files.uploads} disabled={busy} onRemove={files.remove} />
          {statusText ? (
            <Typography type="body-xs" accessibilityLiveRegion="polite" className="px-1 text-grouped-secondary">
              {statusText}
            </Typography>
          ) : null}
          <View style={{ height: toolbarClearance }} />
        </Animated.View>
      </SheetScrollView>
      {source.editable ? (
        <Animated.View
          pointerEvents="box-none"
          className="absolute"
          style={[{ bottom: keyboardGap, left: insets.left + 16, right: insets.right + 16 }, toolbarStyle]}
        >
          <ComposeTools
            files={access.files ? { onPhotos: files.choosePhotos, onFiles: files.chooseFiles } : null}
            templates={
              templatesOn
                ? {
                    library,
                    chosen: template,
                    signatureId,
                    onTemplate: pickTemplate,
                    onSignature: pickSignature,
                    onManageTemplates: () => pushPage("templates"),
                    onManageSignatures: () => pushPage("signatures"),
                  }
                : null
            }
            suggest={
              canSuggest
                ? {
                    hasText: body.trim().length > 0,
                    rewriting,
                    canUndo,
                    onSuggest: () => pushPage("suggestions"),
                    onRewrite: rewriteFromMenu,
                    onDescribe: () => pushPage("rewrite"),
                    onUndo: () => {
                      if (!lastRewrite) return;
                      setUndo((list) => list.slice(0, -1));
                      setBody(lastRewrite.before);
                    },
                  }
                : null
            }
            dictation={dictation}
            disabled={closing || host === null}
            onCleanup={() => pushPage("cleanup")}
          />
        </Animated.View>
      ) : null}
      {wrapping ? (
        <ComposeWrap
          recipient={wrapping.recipient}
          subject={wrapping.subject}
          handedOver={handedOver}
          onWrapped={wrapped}
        />
      ) : null}
    </View>
  );
}
