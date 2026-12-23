import BrowserFullView from "@openbot/ui/features/browser/BrowserFullView";
import { render } from "@solidjs/web";
import type {} from "./browser-address-profiles-e2e-scene";

const nothing = () => undefined;
let dispose: (() => void) | undefined;

window.showAddressScene = ({ tabs, activeTabId, history, profiles }) => {
  dispose?.();
  document.body.replaceChildren();
  window.addressActions = [];
  dispose = render(
    () => (
      <BrowserFullView
        open
        tabs={tabs}
        activeTab={tabs.find((tab) => tab.id === activeTabId)}
        history={history}
        canReopen={false}
        controlForTab={nothing}
        controllerForTab={nothing}
        ownerForTab={nothing}
        profileForTab={profiles ? (tab) => profiles.find((profile) => profile.tabId === tab.id) : undefined}
        onActivateTab={(tabId) => window.addressActions.push({ type: "switch", tabId })}
        onCloseTabs={nothing}
        onNewTab={() => Promise.resolve()}
        onDuplicateTab={nothing}
        onMoveTab={nothing}
        onReopenTab={nothing}
        onReload={nothing}
        onStop={nothing}
        onNavigate={nothing}
        onOpenAddress={(url, tabId) => window.addressActions.push({ type: "open", url, tabId })}
        onSurface={nothing}
        liveViewTabId={null}
        liveViewRuntime={{
          startLiveView: () => Promise.resolve(),
          stopLiveView: () => Promise.resolve(),
          sendLiveViewInput: () => Promise.resolve(),
          onLiveViewEvent: () => nothing,
        }}
        liveViewClipboard={false}
        onBack={nothing}
        onEnterPip={nothing}
      />
    ),
    document.body,
  );
};
