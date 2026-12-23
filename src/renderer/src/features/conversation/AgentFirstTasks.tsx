import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, Loading, Show } from "solid-js";
import { firstRunQuestion } from "../onboarding/first-run-profile";
import type { FirstTask } from "../onboarding/first-run-specialist-tasks";
import { firstRunTransition } from "../onboarding/first-run-transition";
import { QuestionPromptBubble } from "./conversation-cards";
import { useConversationViewScope } from "./conversation-scope";

export function AgentFirstTasks(props: { tasks: readonly FirstTask[]; onSent: () => void }) {
  const { t } = useText();
  const view = useConversationViewScope();
  const [skipped, setSkipped] = createSignal(false);
  const questions = createMemo(() => firstRunQuestion("first", t("onboarding.chat.agent.question"), props.tasks));

  let card: HTMLDivElement | undefined;

  const move = (update: () => void) =>
    firstRunTransition("task", update, card?.closest<HTMLElement>(".conversation-scroll") ?? undefined);

  async function answer(answers: Record<string, string[]>) {
    const label = answers.first?.[0];
    if (label) {
      const task = props.tasks.find((item) => item.label === label);
      if (!task) return false;
      let sent = false;
      await move(() => {
        sent = view.sendCardMessage(task.send);
        if (sent) props.onSent();
      });
      return sent;
    }
    await move(() => setSkipped(true));
    view.setComposerFocusRequest((request) => request + 1);
    return true;
  }

  return (
    <Show when={!skipped()}>
      <Loading>
        <div
          class="first-chat-prompt agent-first-tasks"
          ref={(element) => {
            card = element;
          }}
        >
          <QuestionPromptBubble
            questions={questions()}
            allowCustomAnswer={false}
            plainText
            resetOnSubmit
            quietSubmit
            onSubmit={answer}
            onOpenLink={(url) => void view.openExternalMessageUrl(url)}
          />
        </div>
      </Loading>
    </Show>
  );
}
