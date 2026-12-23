import type { EmailSuggestedReply } from "@openbot/contracts/ipc";
import { createContext, type PropsWithChildren, type RefObject, useContext, useRef } from "react";

interface ComposeSuggestRequest {
  instruction: string;
  fresh: boolean;
}

export interface ComposeBridge {
  serverId: string;
  hasText: () => boolean;
  suggest: (request: ComposeSuggestRequest) => Promise<readonly EmailSuggestedReply[]>;
  pickReply: (text: string) => void;
  rewrite: (instruction: string) => Promise<void>;
}

const ComposeBridgeContext = createContext<RefObject<ComposeBridge | null> | null>(null);

export function ComposeBridgeProvider({ children }: PropsWithChildren) {
  const bridge = useRef<ComposeBridge | null>(null);
  return <ComposeBridgeContext value={bridge}>{children}</ComposeBridgeContext>;
}

export function useComposeBridge(): RefObject<ComposeBridge | null> {
  const bridge = useContext(ComposeBridgeContext);
  if (!bridge) throw new Error("ComposeBridgeProvider is missing.");
  return bridge;
}
