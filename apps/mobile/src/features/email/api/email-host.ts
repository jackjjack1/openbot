import type {
  AttachmentSummary,
  EmailAccountInput,
  EmailAccountPatch,
  EmailAccountRef,
  EmailAccountResult,
  EmailApplyResult,
  EmailAttachmentInput,
  EmailChange,
  EmailDetectInput,
  EmailDetectResult,
  EmailDraftInput,
  EmailDraftRef,
  EmailDraftResult,
  EmailEnhanceInput,
  EmailEnhanceResult,
  EmailListInput,
  EmailListPage,
  EmailOverview,
  EmailPictureData,
  EmailPictureResult,
  EmailPictureUpload,
  EmailSaveResult,
  EmailSendInput,
  EmailSendResult,
  EmailSettings,
  EmailSignatureCardList,
  EmailSignatureDefault,
  EmailSignatureInput,
  EmailSignatureResult,
  EmailSuggestInput,
  EmailSuggestResult,
  EmailTemplateInput,
  EmailTemplateLibrary,
  EmailTemplateRef,
  EmailTemplateResult,
  EmailThread,
  EmailThreadInput,
} from "@openbot/contracts/ipc";
import { EMAIL_DRAFTS_ROUTES } from "@openbot/contracts/team-protocol/email-drafts-v1";
import {
  EMAIL_ROUTES,
  EMAIL_SIGNATURE_CARD_ROUTES,
  EMAIL_TEMPLATE_ROUTES,
} from "@openbot/contracts/team-protocol/email-v1";
import { decodeTeamProtocolV2Json } from "@openbot/contracts/team-protocol/v2";
import {
  decodeRemoteEmailAccountResult,
  decodeRemoteEmailApplyResult,
  decodeRemoteEmailDetectResult,
  decodeRemoteEmailDraftResult,
  decodeRemoteEmailEnhanceResult,
  decodeRemoteEmailListPage,
  decodeRemoteEmailOverview,
  decodeRemoteEmailPictureData,
  decodeRemoteEmailPictureResult,
  decodeRemoteEmailSaveResult,
  decodeRemoteEmailSendResult,
  decodeRemoteEmailSettings,
  decodeRemoteEmailSignatureCardList,
  decodeRemoteEmailSignatureResult,
  decodeRemoteEmailSuggestResult,
  decodeRemoteEmailTemplateLibrary,
  decodeRemoteEmailTemplateResult,
  decodeRemoteEmailThread,
} from "@openbot/team-client/email-decoding";
import type { RemoteFileUpload, RemoteLargeDownload } from "@openbot/team-client/remote-peer";
import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";

export interface MobileEmailHost {
  settings(): Promise<EmailSettings>;
  setSettings(input: EmailSettings): Promise<EmailSettings>;
  overview(): Promise<EmailOverview>;
  detect(input: EmailDetectInput): Promise<EmailDetectResult>;
  addAccount(input: EmailAccountInput): Promise<EmailAccountResult>;
  updateAccount(input: EmailAccountPatch): Promise<EmailAccountResult>;
  removeAccount(input: EmailAccountRef): Promise<EmailApplyResult>;
  list(input: EmailListInput): Promise<EmailListPage>;
  thread(input: EmailThreadInput): Promise<EmailThread>;
  apply(change: EmailChange): Promise<EmailApplyResult>;
  send(input: EmailSendInput): Promise<EmailSendResult>;
  saveDraft(input: EmailDraftInput): Promise<EmailDraftResult>;
  deleteDraft(input: EmailDraftRef): Promise<EmailSendResult>;
  enhance(input: EmailEnhanceInput): Promise<EmailEnhanceResult>;
  templates(): Promise<EmailTemplateLibrary>;
  signatureCards(): Promise<EmailSignatureCardList>;
  saveTemplate(input: EmailTemplateInput): Promise<EmailTemplateResult>;
  removeTemplate(input: EmailTemplateRef): Promise<EmailSaveResult>;
  saveSignature(input: EmailSignatureInput): Promise<EmailSignatureResult>;
  removeSignature(input: EmailTemplateRef): Promise<EmailSaveResult>;
  setDefaultSignature(input: EmailSignatureDefault): Promise<EmailSaveResult>;
  addPicture(input: EmailPictureUpload): Promise<EmailPictureResult>;
  picture(input: EmailTemplateRef): Promise<EmailPictureData>;
  suggest(input: EmailSuggestInput): Promise<EmailSuggestResult>;
  attachment(input: EmailAttachmentInput, download?: RemoteLargeDownload): Promise<RemoteFileUpload>;
  addFile(file: RemoteFileUpload): Promise<AttachmentSummary>;
  discardFile(id: string): Promise<void>;
}

export interface EmailHostTransport {
  request: TeamApiRequest;
  attachment: (input: EmailAttachmentInput, download?: RemoteLargeDownload) => Promise<RemoteFileUpload>;
  addFile: (file: RemoteFileUpload) => Promise<AttachmentSummary>;
  discardFile: (id: string) => Promise<void>;
}

export function createEmailHost(transport: EmailHostTransport): MobileEmailHost {
  const post = <T>(path: string, decode: (value: unknown) => T, body: unknown): Promise<T> =>
    transport.request("POST", path, decode, decodeTeamProtocolV2Json(body));
  return {
    settings: () => post(EMAIL_ROUTES.settings, decodeRemoteEmailSettings, {}),
    setSettings: (input) => post(EMAIL_ROUTES.setSettings, decodeRemoteEmailSettings, input),
    overview: () => post(EMAIL_ROUTES.overview, decodeRemoteEmailOverview, {}),
    detect: (input) => post(EMAIL_ROUTES.detect, decodeRemoteEmailDetectResult, input),
    addAccount: (input) => post(EMAIL_ROUTES.addAccount, decodeRemoteEmailAccountResult, input),
    updateAccount: (input) => post(EMAIL_ROUTES.updateAccount, decodeRemoteEmailAccountResult, input),
    removeAccount: (input) => post(EMAIL_ROUTES.removeAccount, decodeRemoteEmailApplyResult, input),
    list: (input) => post(EMAIL_ROUTES.list, decodeRemoteEmailListPage, input),
    thread: (input) => post(EMAIL_ROUTES.thread, decodeRemoteEmailThread, input),
    apply: (change) => post(EMAIL_ROUTES.apply, decodeRemoteEmailApplyResult, change),
    send: (input) => post(EMAIL_ROUTES.send, decodeRemoteEmailSendResult, input),
    saveDraft: (input) => post(EMAIL_DRAFTS_ROUTES.saveDraft, decodeRemoteEmailDraftResult, input),
    deleteDraft: (input) => post(EMAIL_DRAFTS_ROUTES.deleteDraft, decodeRemoteEmailSendResult, input),
    enhance: (input) => post(EMAIL_ROUTES.enhance, decodeRemoteEmailEnhanceResult, input),
    templates: () => post(EMAIL_TEMPLATE_ROUTES.templates, decodeRemoteEmailTemplateLibrary, {}),
    signatureCards: () => post(EMAIL_SIGNATURE_CARD_ROUTES.cards, decodeRemoteEmailSignatureCardList, {}),
    saveTemplate: (input) => post(EMAIL_TEMPLATE_ROUTES.saveTemplate, decodeRemoteEmailTemplateResult, input),
    removeTemplate: (input) => post(EMAIL_TEMPLATE_ROUTES.removeTemplate, decodeRemoteEmailSaveResult, input),
    saveSignature: (input) => post(EMAIL_TEMPLATE_ROUTES.saveSignature, decodeRemoteEmailSignatureResult, input),
    removeSignature: (input) => post(EMAIL_TEMPLATE_ROUTES.removeSignature, decodeRemoteEmailSaveResult, input),
    setDefaultSignature: (input) => post(EMAIL_TEMPLATE_ROUTES.setDefaultSignature, decodeRemoteEmailSaveResult, input),
    addPicture: (input) => post(EMAIL_TEMPLATE_ROUTES.addPicture, decodeRemoteEmailPictureResult, input),
    picture: (input) => post(EMAIL_TEMPLATE_ROUTES.picture, decodeRemoteEmailPictureData, input),
    suggest: (input) => post(EMAIL_ROUTES.suggest, decodeRemoteEmailSuggestResult, input),
    attachment: transport.attachment,
    addFile: transport.addFile,
    discardFile: transport.discardFile,
  };
}
