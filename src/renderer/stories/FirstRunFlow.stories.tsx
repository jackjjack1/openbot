import { type AgentProviderId, type AppSetupState, LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { accountPort } from "../src/features/account/account-port";
import { FirstRunChat } from "../src/features/onboarding/FirstRunChat";
import { FirstRunFlow, type FirstRunFlowProps } from "../src/features/onboarding/FirstRunFlow";
import { FakeProviderDownloads, lazyProviderAgentStatus, MockedOnboardingApi } from "./onboarding-fixture";

const setupState: AppSetupState = { completed: false, preferredProvider: null, preferredModel: null };
const mobileConnect = {
  onCreateMobileConnect: () => accountPort().auth.createMobileConnect(),
  onCancelMobileConnect: () => accountPort().auth.cancelMobileConnect(),
  onListMobileConnectedDevices: () => accountPort().auth.listMobileConnectedDevices(LOCAL_SERVER_ID),
};

function NewComputerFirstRun(props: {
  args: FirstRunFlowProps;
  downloaded?: boolean;
  failOnce?: AgentProviderId;
  tickMs?: number;
}) {
  return (
    <FakeProviderDownloads
      downloaded={props.downloaded}
      failOnce={props.failOnce}
      tickMs={props.tickMs}
      render={(fake) => (
        <MockedOnboardingApi>
          <FirstRunFlow {...props.args} {...fake} />
        </MockedOnboardingApi>
      )}
    />
  );
}

const args: FirstRunFlowProps = {
  state: setupState,
  agentStatus: lazyProviderAgentStatus,
  crmAvailable: true,
  routinesAvailable: true,
  onSave: fn(async (_provider: AgentProviderId) => undefined),
  onAnalyticsChoice: fn(),
  mobileConnect,
  onAddCustomProvider: fn(async () => "restarted" as const),
  customProviders: [],
};

const meta = {
  title: "Setup/FirstRunFlow",
  component: FirstRunFlow,
  args,
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        onboardingNarrow: {
          name: "Onboarding — 420 × 760",
          styles: { width: "420px", height: "760px" },
        },
      },
    },
  },
  render: (storyArgs) => <NewComputerFirstRun args={storyArgs} />,
} satisfies Meta<typeof FirstRunFlow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SubscriptionQuestion: Story = {};

export const MeetOpenBot: Story = {
  render: () => (
    <MockedOnboardingApi>
      <FirstRunChat
        initialName=""
        mobileConnect={mobileConnect}
        emailAvailable
        crmAvailable
        routinesAvailable
        busy={false}
        error=""
        reference={null}
        onBack={fn()}
        onFinish={fn()}
      />
    </MockedOnboardingApi>
  ),
};

export const SubscriptionQuestionNarrow: Story = {
  globals: { viewport: "onboardingNarrow" },
};

export const LimitedAccess: Story = {
  args: { crmAvailable: false, routinesAvailable: false },
};

export const SubscriptionPath: Story = {
  render: (storyArgs) => <NewComputerFirstRun args={storyArgs} downloaded />,
};

export const FreeStillDownloading: Story = {
  render: (storyArgs) => <NewComputerFirstRun args={storyArgs} tickMs={600} />,
};

export const FreeDownloadFails: Story = {
  render: (storyArgs) => <NewComputerFirstRun args={storyArgs} failOnce="opencode" />,
};

export const FinishFails: Story = {
  args: {
    onSave: fn(async () => {
      throw new Error("The settings file is read-only.");
    }),
  },
};

const ACCOUNT_SERVERS: NonNullable<FirstRunFlowProps["existingServers"]> = [
  { id: "host-7f3a91c2", name: "MacBook-Pro", state: "online", logoUrl: null },
  { id: "host-0b6d44e8", name: "MacBook-Air", state: "offline", logoUrl: null },
  { id: "host-52c9e0aa", name: "Research server on a Hetzner VPS in Falkenstein", state: "connecting", logoUrl: null },
];

export const ExistingServers: Story = {
  args: {
    existingServers: ACCOUNT_SERVERS,
    onOpenServer: fn(async () => new Promise<boolean>(() => undefined)),
  },
};

export const ExistingServerOpenFails: Story = {
  args: {
    existingServers: ACCOUNT_SERVERS,
    onOpenServer: fn(async () => {
      throw new Error("The server did not answer.");
    }),
  },
};
