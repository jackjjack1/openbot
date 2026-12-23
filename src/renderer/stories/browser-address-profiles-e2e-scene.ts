import type { BrowserTab, BrowserTabLabel } from "@openbot/contracts/ipc";
import type { BrowserHistoryEntry } from "@openbot/ui/features/browser/browser-suggestions";

export interface AddressScene {
  tabs: BrowserTab[];
  activeTabId: string | null;
  history: BrowserHistoryEntry[];
  profiles: BrowserTabLabel[] | null;
}

export type AddressAction =
  | { type: "switch"; tabId: string }
  | { type: "open"; url: string; tabId: string | undefined };

declare global {
  interface Window {
    addressActions: AddressAction[];
    showAddressScene: (scene: AddressScene) => void;
  }
}
