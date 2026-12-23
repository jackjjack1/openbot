import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { ChevronDown, ContextMenu, FolderPlus, Input, Pencil } from "@openbot/ui";
import { onCleanup, Show } from "solid-js";
import { useText } from "../../text";
import { useSidebarScope } from "./sidebar-scope";

type SectionAction = { kind: "rename"; sectionId: string } | { kind: "create"; chatId?: string };

export function SidebarSectionAction(props: SectionAction) {
  const { t } = useText();
  const { startCreateSection, startRenameSection } = useSidebarScope();
  function editSection() {
    if (props.kind === "rename") startRenameSection(props.sectionId);
    else startCreateSection(props.chatId);
  }
  return (
    <ContextMenu.Item onSelectAfterClose={editSection}>
      <Show
        when={props.kind === "rename"}
        fallback={<FolderPlus class="agent-context-icon size-4" aria-hidden="true" />}
      >
        <Pencil class="agent-context-icon size-4" aria-hidden="true" />
      </Show>
      <span>{t(props.kind === "rename" ? "common.rename" : "sidebar.new.section")}</span>
    </ContextMenu.Item>
  );
}

export function SidebarSectionEditor() {
  const {
    cancelSectionEditor,
    leaveSectionEditor,
    pending,
    releaseSectionNameInput,
    saveSectionEditor,
    setSectionNameInput,
    updateSectionEditorName,
  } = useSidebarScope();
  const { t } = useText();
  const editor = () => pending.sectionEditor;
  let element: HTMLInputElement | undefined;
  let stopWaitingForWindow: (() => void) | undefined;
  let removed = false;
  onCleanup(() => {
    removed = true;
    stopWaitingForWindow?.();
    releaseSectionNameInput(element);
  });
  return (
    <header class="sidebar-section-editor-wrap">
      <Input
        ref={(input: HTMLInputElement) => {
          element = input;
          setSectionNameInput(input);
        }}
        class="sidebar-section-editor"
        value={editor()?.name ?? ""}
        onValueChange={updateSectionEditorName}
        maxlength={INPUT_LIMITS.sidebarSectionName}
        aria-label={
          editor()?.target.kind === "rename" ? t("sidebar.section.renameLabel") : t("sidebar.section.newNameLabel")
        }
        aria-invalid={editor()?.error ? "true" : undefined}
        title={editor()?.error ?? undefined}
        disabled={editor()?.saving === true}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "Escape") return;
          if (event.keyCode === 229 || event.isComposing) return;
          event.preventDefault();
          if (event.key === "Escape") cancelSectionEditor();
          else void saveSectionEditor();
        }}
        onBlur={(event) => {
          if (removed) {
            cancelSectionEditor();
            return;
          }
          const input = event.currentTarget;
          if (input.ownerDocument.activeElement !== input) {
            leaveSectionEditor();
            return;
          }
          const view = input.ownerDocument.defaultView;
          if (!view || stopWaitingForWindow) return;
          const recheck = () => {
            stopWaitingForWindow = undefined;
            if (input.ownerDocument.activeElement !== input) leaveSectionEditor();
          };
          view.addEventListener("focus", recheck, { once: true });
          stopWaitingForWindow = () => view.removeEventListener("focus", recheck);
        }}
      />
      <ChevronDown class="sidebar-section-editor-chevron size-4" aria-hidden="true" />
      <Show when={editor()?.error}>
        {(message) => (
          <span class="ui-field-error sidebar-section-editor-error" role="alert">
            {message()}
          </span>
        )}
      </Show>
    </header>
  );
}

export function SidebarSectionDraft(draftProps: { parentId: string | null }) {
  const { pending } = useSidebarScope();
  const { t } = useText();
  const here = () => {
    const target = pending.sectionEditor?.target;
    return target?.kind === "create" && (target.parentId ?? null) === draftProps.parentId;
  };
  return (
    <Show when={here()}>
      <section class="sidebar-chat-group sidebar-section sidebar-section-draft" aria-label={t("sidebar.new.section")}>
        <SidebarSectionEditor />
      </section>
    </Show>
  );
}
