import {
  EMAIL_EMPTY_TEMPLATE_LIBRARY,
  EMAIL_TEMPLATE_LIMITS,
  type EmailSignature,
  type EmailTemplate,
  type EmailTemplateLibrary,
} from "@openbot/contracts/ipc";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "heroui-native";
import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { useEmailHost } from "@/features/email/hooks/use-email-host";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { haptics } from "@/shared/lib/haptics";
import { currentText, useText } from "@/shared/lib/text";
import { EMAIL_ERROR_KEYS } from "./email-account-text";

type LibraryChange = (library: EmailTemplateLibrary) => EmailTemplateLibrary;

function useEmailLibraryCache(serverId: string): (change: LibraryChange) => void {
  const queryClient = useQueryClient();
  const queryScope = useQueryScope();
  return useCallback(
    (change: LibraryChange) => {
      queryClient.setQueryData<EmailTemplateLibrary>(queryKeys.emailTemplates(queryScope, serverId), (stored) =>
        change(stored ?? EMAIL_EMPTY_TEMPLATE_LIBRARY),
      );
    },
    [queryClient, queryScope, serverId],
  );
}

export function useEmailToast() {
  const { toast } = useToast();
  return useCallback(
    (label: string, options: { description?: string; variant?: "success" | "default" } = {}) => {
      toast.show({ variant: options.variant ?? "success", label, description: options.description });
    },
    [toast],
  );
}

export function withTemplate(template: EmailTemplate): LibraryChange {
  return (library) => {
    const known = library.templates.some((entry) => entry.id === template.id);
    return {
      ...library,
      templates: known
        ? library.templates.map((entry) => (entry.id === template.id ? template : entry))
        : [...library.templates, template],
    };
  };
}

function withoutTemplate(id: string): LibraryChange {
  return (library) => ({ ...library, templates: library.templates.filter((entry) => entry.id !== id) });
}

export function withSignature(signature: EmailSignature): LibraryChange {
  return (library) => {
    const known = library.signatures.some((entry) => entry.id === signature.id);
    return {
      ...library,
      signatures: known
        ? library.signatures.map((entry) => (entry.id === signature.id ? signature : entry))
        : [...library.signatures, signature],
    };
  };
}

function withoutSignature(id: string): LibraryChange {
  return (library) => ({
    ...library,
    signatures: library.signatures.filter((entry) => entry.id !== id),
    defaults: library.defaults.filter((entry) => entry.signatureId !== id),
  });
}

export function withDefaultSignature(accountId: string, signatureId: string | null): LibraryChange {
  return (library) => {
    const others = library.defaults.filter((entry) => entry.accountId !== accountId);
    return { ...library, defaults: signatureId === null ? others : [...others, { accountId, signatureId }] };
  };
}

export function defaultSignatureId(library: EmailTemplateLibrary, accountId: string): string | null {
  const id = library.defaults.find((entry) => entry.accountId === accountId)?.signatureId ?? null;
  return library.signatures.some((signature) => signature.id === id) ? id : null;
}

export function limitName(name: string): string {
  return name.slice(0, EMAIL_TEMPLATE_LIMITS.name);
}

export function useLibraryActions(serverId: string, kind: "template" | "signature") {
  const host = useEmailHost(serverId);
  const updateLibrary = useEmailLibraryCache(serverId);
  const toast = useEmailToast();
  const { t, errorMessage } = useText();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: string, name: string, onRemoved?: () => void) {
    if (!host || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    const text = currentText();
    try {
      const result = kind === "template" ? await host.removeTemplate({ id }) : await host.removeSignature({ id });
      if (!result.ok) {
        void haptics.notification("error");
        setError(text.t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      toast(text.t("mobile.emailAccounts.templates.deleted", { name }), { variant: "default" });
      onRemoved?.();
      updateLibrary(kind === "template" ? withoutTemplate(id) : withoutSignature(id));
    } catch (cause) {
      void haptics.notification("error");
      setError(text.errorMessage(cause, text.t("mobile.emailAccounts.failed")));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function confirmRemove({ id, name }: { id: string | null; name: string }, onRemoved?: () => void) {
    if (!host || id === null || pending.current) return;
    void haptics.notification("warning");
    Alert.alert(
      t("mobile.emailAccounts.templates.deleteTitle", { name }),
      t(
        kind === "template"
          ? "mobile.emailAccounts.templates.deleteBody"
          : "mobile.emailAccounts.signatures.deleteBody",
      ),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.emailAccounts.templates.delete"),
          style: "destructive",
          onPress: () => void remove(id, name, onRemoved),
        },
      ],
    );
  }

  async function duplicate(source: EmailTemplate | EmailSignature) {
    if (!host || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const copy = {
        id: null,
        name: limitName(t("mobile.emailAccounts.templates.copyName", { name: source.name })),
        text: source.text,
      };
      const result =
        "design" in source
          ? await host.saveTemplate({
              ...copy,
              subject: source.subject,
              design: source.design,
              color: source.color,
              logo: source.logo,
              picture: source.picture,
            })
          : await host.saveSignature(copy);
      if (!result.ok) {
        setError(t(EMAIL_ERROR_KEYS[result.error]));
        return;
      }
      updateLibrary("template" in result ? withTemplate(result.template) : withSignature(result.signature));
      void haptics.notification("success");
      const saved = "template" in result ? result.template : result.signature;
      toast(t("mobile.emailAccounts.templates.saved", { name: saved.name }));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          t(
            kind === "template"
              ? "mobile.emailAccounts.template.saveFailed"
              : "mobile.emailAccounts.signature.saveFailed",
          ),
        ),
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { host, updateLibrary, toast, pending, busy, error, setError, confirmRemove, duplicate };
}
