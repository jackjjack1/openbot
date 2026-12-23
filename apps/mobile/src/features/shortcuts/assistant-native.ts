import { type NativeModule, requireOptionalNativeModule } from "expo";
import { pendingNavigation } from "@/shared/lib/pending-navigation";

export interface AssistantRequest {
  gesture: string;
}

interface AssistantScreenshot {
  base64: string;
  size: number;
  width: number;
  height: number;
}

declare class AssistantModule extends NativeModule<{
  onAssistantOpen: (request: AssistantRequest) => void;
}> {
  readonly supported: boolean;
  status(): "active" | "selected" | "other";
  openSettings(): Promise<boolean>;
  takeGesture(id: string): boolean;
  panelVisible(): boolean;
  panelActive(id: string): boolean;
  preferences(): { panel: boolean; screenshot: boolean };
  configure(panel: boolean, screenshot: boolean): void;
  screenshot(id: string): Promise<AssistantScreenshot | null>;
  closePanel(id: string, open: boolean): Promise<void>;
}

const native = requireOptionalNativeModule<AssistantModule>("OpenBotAssistant");
export const assistant = native?.supported ? native : null;
export const assistantNavigation = pendingNavigation<AssistantRequest>();

export function installAssistant(): void {
  assistant?.addListener("onAssistantOpen", assistantNavigation.receive);
}
