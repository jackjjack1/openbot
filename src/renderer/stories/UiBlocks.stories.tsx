import {
  UI_API_KEY_SCOPE_FIELD_ID,
  UI_CONFIRM_EDIT_ACTION_ID,
  type UiBlockResponse,
  type UiBlockSpec,
  type UiBlockState,
  uiBlockOutcomeText,
} from "@openbot/contracts/ui-blocks";
import {
  UiBlockingBlock,
  type UiBlockingBlockProps,
} from "@openbot/ui/features/conversation/ui-blocks/UiBlockingBlock";
import { createSignal } from "solid-js";
import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";

type Example = Pick<UiBlockingBlockProps, "spec" | "state" | "onRespond" | "canEditPreview"> & { width?: string };

function resolved(spec: UiBlockSpec, response: UiBlockResponse): UiBlockState {
  return { response, outcome: uiBlockOutcomeText(spec, response), status: "answered" };
}

function ExampleCard(props: Example) {
  const [result, setResult] = createSignal<UiBlockState>();
  function answer(response: UiBlockResponse, preview?: string) {
    props.onRespond(response, preview);
    setResult(resolved(props.spec, response));
  }
  return (
    <main class="foundation-story">
      <div style={{ "max-width": props.width }}>
        <UiBlockingBlock
          state={result() ?? props.state}
          spec={props.spec}
          canEditPreview={props.canEditPreview}
          onSkip={() => setResult({ status: "closed" })}
          onRespond={answer}
        />
      </div>
    </main>
  );
}

const message = {
  type: "confirm",
  title: "Send the schedule to the lab?",
  preview:
    "The calibration starts at 08:00 on Friday. Bring the two spare sensors and the test records. We will use the west entrance.",
  fields: [
    { label: "Recipient", value: "lab@example.test" },
    {
      label: "Sender",
      select: "sender",
      options: ["project@example.test", "service@example.test", "team@example.test"],
    },
    { label: "Subject", value: "Friday calibration" },
  ],
  actions: [
    { id: "send", style: "primary", label: "Send schedule" },
    { id: UI_CONFIRM_EDIT_ACTION_ID, label: "Edit schedule" },
    { id: "cancel", style: "ghost", label: "Cancel" },
  ],
} satisfies UiBlockSpec;

const meta = {
  title: "Conversation/UiBlocks",
  render: ExampleCard,
  args: { onRespond: fn(), spec: message },
  parameters: { a11y: { test: "error" }, layout: "fullscreen" },
} satisfies Meta<Example>;

export default meta;
type Story = StoryObj<Example>;

export const ConfirmPending: Story = { args: { canEditPreview: true } };
export const ConfirmAnswered: Story = {
  args: { state: resolved(message, { actionId: "send", values: { sender: "service@example.test" } }) },
};
export const ConfirmExpired: Story = { args: { state: { status: "expired" } } };
export const ConfirmLongPreview: Story = {
  args: {
    spec: {
      ...message,
      preview: Array.from({ length: 10 }, (_, i) => `Test ${i + 1}\n${message.preview}`).join("\n\n"),
    },
  },
};
export const ConfirmDangerHold: Story = {
  args: {
    spec: {
      title: "Remove the test archive?",
      type: "confirm",
      confirmHold: 1200,
      danger: true,
      fields: [
        { label: "Folder", value: "Lab 4" },
        { label: "Files", value: "3,479" },
      ],
      actions: [
        { id: "remove", style: "danger", label: "Remove archive" },
        { id: "back", style: "ghost", label: "Keep archive" },
      ],
    },
  },
};
const longQuestions = {
  type: "confirm",
  title: "Confirma as três decisões?",
  preview: "Resumo do plano: enviar os relatórios semanais no novo formato e avisar a equipe antes de sexta-feira.",
  fields: [
    {
      label: "Qual é o prazo para a entrega do primeiro relatório semanal à diretoria?",
      select: "deadline",
      options: ["Sexta-feira, 26 de dezembro, antes do meio-dia", "Segunda-feira, 29 de dezembro, até o fim do dia"],
    },
    {
      label: "Quem deve receber o relatório depois da aprovação final?",
      select: "audience",
      options: ["Apenas a diretoria e o responsável financeiro", "Toda a equipe do projeto"],
    },
    {
      label: "Como devemos tratar os dados em falta dos meses anteriores?",
      select: "missing",
      options: ["Manter as células vazias e adicionar uma nota", "Usar a média dos três meses anteriores"],
    },
  ],
  actions: [
    { id: "confirm", style: "primary", label: "Confirmar respostas" },
    { id: "later", label: "Agora não" },
  ],
} satisfies UiBlockSpec;
export const ConfirmLongSelects: Story = { args: { spec: longQuestions, width: "540px" } };
export const ConfirmLongSelectsNarrow: Story = { args: { spec: longQuestions, width: "348px" } };
export const ConfirmLongSelectsAnswered: Story = {
  args: {
    spec: longQuestions,
    width: "540px",
    state: resolved(longQuestions, {
      actionId: "confirm",
      values: {
        deadline: "Segunda-feira, 29 de dezembro, até o fim do dia",
        audience: "Toda a equipe do projeto",
        missing: "Usar a média dos três meses anteriores",
      },
    }),
  },
};
export const ConfirmManyActions: Story = {
  args: {
    width: "540px",
    spec: {
      type: "confirm",
      title: "How do you want to share the result?",
      preview: "The sensors passed all tests.",
      actions: [
        { id: "post", style: "primary", label: "Publish on the team page" },
        { id: "review", label: "Request a review from a manager" },
        { id: "save", label: "Save to the archive" },
      ],
    },
  },
};

const plan = {
  type: "confirm",
  title: "Find the cause of the data gap",
  fields: [
    { label: "Step 1", value: "Read the sensor log." },
    { label: "Step 2", value: "Run the test again." },
  ],
  actions: [
    { id: "test", style: "primary", label: "Start test" },
    { id: "log", label: "Read the log only" },
    { id: "cancel", style: "ghost", label: "Cancel" },
  ],
} satisfies UiBlockSpec;

const mail = {
  type: "confirm",
  title: "Send the report?",
  fields: [
    { label: "From", value: "lab@example.test" },
    { label: "To", value: "engineer@example.test" },
    { label: "Subject", value: "Sensor test" },
  ],
  preview: "The log shows a break in the data at 16:00. Please check the sensor connection.",
  actions: [
    { id: "send", style: "primary", confirm: true, label: "Send report" },
    { id: "stop", label: "Cancel" },
  ],
} satisfies UiBlockSpec;

function countdown(actionId: string): UiBlockState {
  return { status: "pending", autoAnswer: { actionId, at: new Date(Date.now() + 10_000).toISOString() } };
}

function automatic(spec: UiBlockSpec, actionId: string, allowed: boolean): UiBlockState {
  return {
    ...resolved(spec, { actionId }),
    autoAnswer: { at: new Date().toISOString(), actionId, done: true, allowed },
  };
}

export const PlanCountdown: Story = {
  render: (props) => <ExampleCard {...props} spec={plan} state={countdown("test")} />,
};
export const PlanAutoAnswered: Story = { args: { spec: plan, state: automatic(plan, "test", false) } };
export const EmailSendAsk: Story = {
  args: {
    spec: {
      ...mail,
      actions: mail.actions.toSpliced(1, 0, {
        id: "allow",
        label: "Allow all reports",
        confirm: true,
        style: "primary",
      }),
    },
  },
};
export const EmailSendCountdown: Story = {
  render: (props) => <ExampleCard {...props} spec={mail} state={countdown("send")} />,
};
export const EmailSendAutoSent: Story = { args: { spec: mail, state: automatic(mail, "send", true) } };

const sensors = {
  type: "choice",
  title: "Which sensors do you want to test?",
  multiple: true,
  submit: "Test sensors",
  options: [
    { id: "indoor", label: "Inside", meta: "12", selected: true },
    { id: "outdoor", label: "Outside", meta: "18" },
    { id: "backup", label: "Spares", meta: "3" },
  ],
} satisfies UiBlockSpec;
export const ChoicePending: Story = { args: { spec: sensors } };
export const ChoiceAnswered: Story = {
  args: { spec: sensors, state: resolved(sensors, { actionId: "submit", values: { selected: ["indoor", "backup"] } }) },
};
export const ChoiceSingle: Story = {
  args: {
    spec: {
      type: "choice",
      title: "Select a test site",
      options: [
        { id: "lab", label: "Lab" },
        { id: "roof", label: "Roof", meta: "Permit required" },
      ],
    },
  },
};

const replies = {
  type: "quick_replies",
  title: "The last sensor is offline. What do you want to do?",
  allowText: true,
  options: [
    { id: "retry", label: "Try again" },
    { id: "log", label: "Show the log" },
    { id: "wait", label: "Wait one hour" },
    { id: "stop", label: "Stop the test" },
  ],
} satisfies UiBlockSpec;
export const QuickRepliesPending: Story = { args: { spec: replies } };
export const QuickRepliesAnswered: Story = { args: { spec: replies, state: resolved(replies, { actionId: "log" }) } };

const visit = {
  type: "form",
  title: "Schedule a visit",
  submit: "Book visit",
  fields: [
    { kind: "text", id: "name", required: true, label: "Visitor", placeholder: "Full name" },
    { kind: "select", id: "area", required: true, label: "Area", options: ["Lab", "Office", "Workshop"] },
    { kind: "date", id: "date", label: "Visit date" },
    { kind: "segmented", id: "time", label: "Time", options: ["Morning", "Afternoon", "Evening"], value: "Morning" },
    { kind: "textarea", id: "note", label: "Instructions", placeholder: "Access requirements" },
  ],
} satisfies UiBlockSpec;
export const FormPending: Story = { args: { spec: visit } };
export const Narrow: Story = { args: { spec: visit, width: "360px" } };
export const FormAnswered: Story = {
  args: {
    spec: visit,
    state: resolved(visit, {
      actionId: "submit",
      values: { name: "Rob", area: "Lab", date: "2026-12-21", time: "Afternoon", note: "Bring a spare battery." },
    }),
  },
};
export const FormLongSegmentedOptions: Story = {
  args: {
    spec: {
      type: "form",
      title: "Send a test report",
      submit: "Confirm",
      fields: [
        {
          kind: "segmented",
          id: "audience",
          label: "Recipients",
          options: ["Everyone who works in the lab", "Only the engineers on duty today", "All staff"],
        },
        {
          kind: "segmented",
          id: "format",
          label: "Content",
          options: ["A summary of all completed tests", "Failures only", "All measurements and test records"],
        },
      ],
    },
  },
};

const credentials = {
  type: "form",
  title: "Save the lab account",
  submit: "Save to Vault",
  fields: [
    { kind: "text", id: "website", label: "Website", value: "lab.example.test", required: true },
    { kind: "text", id: "username", label: "User", value: "engineer" },
    { kind: "text", id: "password", label: "Password", secret: true, required: true },
  ],
} satisfies UiBlockSpec;
export const SecretFormPending: Story = { args: { spec: credentials } };
export const SecretFormAnswered: Story = {
  args: {
    spec: credentials,
    state: resolved(credentials, { actionId: "submit", values: { website: "lab.example.test", username: "engineer" } }),
  },
};
export const ApiKeyPending: Story = {
  args: {
    spec: {
      type: "form",
      title: "Set the access key for the lab",
      submit: "Save key",
      fields: [
        { kind: "text", id: "key", secret: true, required: true, label: "LAB_API_KEY" },
        {
          kind: "segmented",
          id: UI_API_KEY_SCOPE_FIELD_ID,
          label: "Save for",
          options: ["All agents (Vault)", "Only this agent"],
          value: "All agents (Vault)",
          required: true,
        },
      ],
    },
  },
};
