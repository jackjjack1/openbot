import { EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { useToast } from "heroui-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  useComposerDictation,
  useComposerDictationWithSettings,
} from "@/features/chat/components/use-composer-dictation";
import type { DictationPhase } from "@/features/chat/model/voice-dictation";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { useText } from "@/shared/lib/text";
import { joinDictation } from "../model/compose-text";
import { loadDictationCleanup, useDictationCleanup } from "../model/dictation-cleanup";

export interface ComposeDictation {
  phase: DictationPhase;
  listening: boolean;
  cleaning: boolean;
  busy: boolean;
  toggle: () => void;
  stop: () => void;
}

export function useComposeDictation({
  host,
  enabled,
  focused,
  body,
  onBody,
}: {
  host: MobileEmailHost | null;
  enabled: boolean;
  focused: boolean;
  body: string;
  onBody: (text: string) => void;
}): ComposeDictation {
  const { t, errorMessage } = useText();
  const { toast } = useToast();
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const onBodyRef = useRef(onBody);
  onBodyRef.current = onBody;
  const hostRef = useRef(host);
  hostRef.current = host;
  const baseRef = useRef<string | null>(null);
  const request = useRef(0);
  const mounted = useRef(true);
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    void loadDictationCleanup();
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current += 1;
    };
  }, []);

  const onDraft = useCallback((text: string) => {
    bodyRef.current = text;
    onBodyRef.current(text);
  }, []);
  const readDraft = useCallback(() => bodyRef.current, []);
  const dictation = useComposerDictationWithSettings(
    useComposerDictation({ enabled: enabled && !cleaning, focused, readDraft, onDraft }),
  );
  const { phase, active, start, finish } = dictation;

  const cleanUp = useCallback(
    (base: string, dictated: string) => {
      const current = hostRef.current;
      const { enabled: on, choice } = useDictationCleanup.getState();
      if (!current || !on || !dictated.startsWith(base)) return;
      const added = dictated.slice(base.length).trim();
      if (added.length === 0 || added.length > EMAIL_LIMITS.dictation) return;
      const id = ++request.current;
      setCleaning(true);
      current
        .enhance({ text: added, provider: choice?.provider ?? null, model: choice?.model ?? null })
        .then((result) => {
          if (id !== request.current || !mounted.current || bodyRef.current !== dictated) return;
          const next = joinDictation(base, result.text);
          bodyRef.current = next;
          onBodyRef.current(next);
        })
        .catch((error: unknown) => {
          if (id !== request.current || !mounted.current) return;
          toast.show({
            variant: "danger",
            label: t("mobile.emailCompose.cleanFailed"),
            description: errorMessage(error, t("mobile.emailCompose.cleanFailed")),
          });
        })
        .finally(() => {
          if (id === request.current && mounted.current) setCleaning(false);
        });
    },
    [errorMessage, t, toast],
  );

  const previousPhase = useRef(phase);
  useEffect(() => {
    const ended = previousPhase.current !== "idle" && phase === "idle";
    if (previousPhase.current === "idle" && phase !== "idle") baseRef.current ??= bodyRef.current;
    previousPhase.current = phase;
    if (!ended) return;
    const base = baseRef.current;
    baseRef.current = null;
    if (base !== null) cleanUp(base, bodyRef.current);
  }, [phase, cleanUp]);

  const toggle = useCallback(() => {
    if (active) {
      void finish();
      return;
    }
    if (cleaning) {
      request.current += 1;
      setCleaning(false);
      return;
    }
    const base = bodyRef.current;
    if (start()) baseRef.current = base;
  }, [active, cleaning, finish, start]);

  return {
    phase,
    listening: active,
    cleaning,
    busy: active || phase !== "idle" || cleaning,
    toggle,
    stop: finish,
  };
}
