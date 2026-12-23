import {
  ARCHIVED_RETENTION_KINDS,
  isRetentionDays,
  MAX_RETENTION_DAYS,
  RETENTION_KINDS,
  type RetentionCounts,
  type RetentionKind,
  type RetentionPolicy,
  type RetentionPreview,
  retentionArchives,
  retentionHasFiles,
} from "@openbot/contracts/ipc";
import { isOneOf } from "@openbot/contracts/runtime-values";
import type { AppTextKey } from "@openbot/i18n";
import {
  Archive,
  Button,
  CalendarClock,
  ConfirmDialog,
  Input,
  Paperclip,
  Popover,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Trash2,
  TriangleAlert,
} from "@openbot/ui";
import type { JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  createStore,
  createUniqueId,
  For,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import { useText } from "../../text";

const PRESETS = [7, 14, 30, 60, 90, 180, 365];
const CUSTOM = "custom";
const PREVIEW_DELAY_MS = 250;

type Period = "archiveDays" | "deleteDays";

const PERIOD_LABELS = {
  archiveDays: "files.retention.archiveAfter",
  deleteDays: "files.retention.deleteAfter",
} as const satisfies Record<Period, AppTextKey>;

const KIND_LABELS = {
  threads: "files.retention.kind.threads",
  memories: "files.retention.kind.memories",
  main: "files.retention.kind.main",
  channels: "files.retention.kind.channels",
  runs: "files.retention.kind.runs",
} as const satisfies Record<RetentionKind, AppTextKey>;

const KIND_NOTES = {
  threads: "files.retention.kindNote.threads",
  memories: "files.retention.kindNote.memories",
  main: "files.retention.kindNote.main",
  channels: "files.retention.kindNote.channels",
  runs: "files.retention.kindNote.runs",
} as const satisfies Record<RetentionKind, AppTextKey>;

const KIND_COUNTS = {
  threads: "files.retention.count.threads",
  memories: "files.retention.count.memories",
  main: "files.retention.count.main",
  channels: "files.retention.count.channels",
  runs: "files.retention.count.runs",
} as const satisfies Record<RetentionKind, string>;

const GROUPS = [
  { label: "files.retention.group.archive", kinds: ARCHIVED_RETENTION_KINDS },
  {
    label: "files.retention.group.delete",
    kinds: RETENTION_KINDS.filter((kind) => !isOneOf(ARCHIVED_RETENTION_KINDS, kind)),
  },
] as const satisfies ReadonlyArray<{ label: AppTextKey; kinds: readonly RetentionKind[] }>;

export interface RetentionSectionProps {
  policy: RetentionPolicy;
  onPreview: (policy: RetentionPolicy) => Promise<RetentionPreview | null>;
  onSave: (policy: RetentionPolicy) => Promise<void>;
}

function copy(policy: RetentionPolicy): RetentionPolicy {
  return { ...policy, kinds: [...policy.kinds] };
}

function total(counts: RetentionCounts): number {
  return RETENTION_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
}

function normalize(policy: RetentionPolicy): void {
  if (retentionArchives(policy) && policy.deleteDays <= policy.archiveDays)
    policy.deleteDays =
      PRESETS.find((days) => days > policy.archiveDays) ?? Math.min(policy.archiveDays + 30, MAX_RETENTION_DAYS);
  if (!retentionHasFiles(policy)) policy.files = false;
}

function samePolicy(left: RetentionPolicy, right: RetentionPolicy): boolean {
  return (
    left.enabled === right.enabled &&
    left.files === right.files &&
    left.deleteDays === right.deleteDays &&
    (!retentionArchives(left) || left.archiveDays === right.archiveDays) &&
    left.kinds.join() === right.kinds.join()
  );
}

export function RetentionSection(props: RetentionSectionProps): JSX.Element {
  const { t, format, errorMessage } = useText();
  const heading = createUniqueId();
  const switchId = createUniqueId();
  const [state, setState] = createStore<{
    draft: RetentionPolicy;
    counted: { policy: RetentionPolicy; preview: RetentionPreview | null } | null;
    review: boolean;
    error: string | null;
  }>({ draft: untrack(() => copy(props.policy)), counted: null, review: false, error: null });
  const draft = () => state.draft;
  const included = (kind: RetentionKind) => draft().kinds.includes(kind);
  const changed = createMemo(() => draft().enabled && !samePolicy(draft(), props.policy));
  const edit = (change: (policy: RetentionPolicy) => void) =>
    setState((next) => {
      change(next.draft);
      normalize(next.draft);
      next.error = null;
    });
  const show = (policy: RetentionPolicy) =>
    setState((next) => {
      next.draft = copy(policy);
      next.error = null;
    });
  const focusSwitch = () => onSettled(() => document.getElementById(switchId)?.focus());

  createEffect(
    () => copy(props.policy),
    (policy) => show(policy),
  );

  createEffect(
    () => {
      const policy = draft();
      return policy.enabled && policy.kinds.length > 0 ? copy(policy) : null;
    },
    (policy) => {
      if (!policy) return;
      let current = true;
      const timer = setTimeout(() => {
        props
          .onPreview(policy)
          .then((preview) => {
            if (!current) return;
            setState((next) => {
              next.counted = { policy, preview };
            });
          })
          .catch(() => {
            if (!current) return;
            setState((next) => {
              next.counted = { policy, preview: null };
            });
          });
      }, PREVIEW_DELAY_MS);
      return () => {
        current = false;
        clearTimeout(timer);
      };
    },
  );

  async function setEnabled(enabled: boolean): Promise<void> {
    if (enabled || !props.policy.enabled) {
      edit((policy) => {
        policy.enabled = enabled;
        if (!enabled) policy.files = false;
      });
      return;
    }
    const stopped = { ...copy(props.policy), enabled: false, files: false };
    show(stopped);
    try {
      await props.onSave(stopped);
    } catch (error) {
      show(copy(props.policy));
      setState((next) => {
        next.error = errorMessage(error, t("files.retention.saveFailed"));
      });
    }
  }

  async function save(): Promise<void> {
    try {
      await props.onSave(copy(state.draft));
      setState((next) => {
        next.review = false;
        next.error = null;
      });
      focusSwitch();
    } catch (error) {
      setState((next) => {
        next.error = errorMessage(error, t("files.retention.saveFailed"));
      });
    }
  }

  const archiveNote = (): AppTextKey => {
    if (!included("memories")) return "files.retention.archiveNote.threads";
    return included("threads") ? "files.retention.archiveNote.both" : "files.retention.archiveNote.memories";
  };
  const deleteNote = (): AppTextKey => {
    if (!included("runs")) return "files.retention.deleteNote.activity";
    return draft().kinds.length === 1 ? "files.retention.deleteNote.runs" : "files.retention.deleteNote.both";
  };
  const counted = () => (state.counted && samePolicy(state.counted.policy, draft()) ? state.counted : null);
  const preview = () => counted()?.preview ?? null;
  const summary = () => {
    if (draft().kinds.length === 0) return t("files.retention.choose");
    const result = counted();
    if (!result) return "";
    if (!result.preview) return t("files.retention.previewFailed");
    const archive = total(result.preview.archive);
    const remove = total(result.preview.delete);
    const items = [
      ...(archive ? [t("files.retention.toArchive", { count: archive })] : []),
      ...(remove ? [t("files.retention.toDelete", { count: remove })] : []),
    ];
    return t(props.policy.enabled ? "files.retention.nextRun" : "files.retention.firstRun", {
      items: items.join(" · ") || t("files.retention.nothingDue"),
    });
  };

  return (
    <section class="storage-section" aria-labelledby={heading}>
      <h3 id={heading} class="storage-section-heading">
        {t("files.retention.title")}
      </h3>
      <ul class="storage-rows">
        <RetentionRow
          title={t("files.retention.cleanup")}
          note={t(draft().enabled ? "files.retention.on" : "files.retention.off")}
        >
          <Switch
            id={switchId}
            aria-label={t("files.retention.cleanup")}
            checked={draft().enabled}
            onChange={(enabled: boolean) => void setEnabled(enabled)}
          />
        </RetentionRow>
        <Show when={draft().enabled}>
          <Show when={retentionArchives(draft())}>
            <RetentionRow title={t("files.retention.archiveAfter")} note={t(archiveNote())}>
              <PeriodSelect policy={draft()} period="archiveDays" onEdit={edit} />
            </RetentionRow>
          </Show>
          <Show when={draft().kinds.length}>
            <RetentionRow title={t("files.retention.deleteAfter")} note={t(deleteNote())}>
              <PeriodSelect policy={draft()} period="deleteDays" onEdit={edit} />
            </RetentionRow>
          </Show>
          <Show when={retentionHasFiles(draft())}>
            <RetentionRow
              title={t("files.retention.files")}
              note={t(draft().files ? "files.retention.filesOn" : "files.retention.filesOff")}
            >
              <Switch
                aria-label={t("files.retention.files")}
                checked={draft().files}
                onChange={(files: boolean) =>
                  edit((policy) => {
                    policy.files = files;
                  })
                }
              />
            </RetentionRow>
          </Show>
        </Show>
      </ul>
      <Show when={draft().enabled}>
        <For each={GROUPS}>
          {(group) => (
            <KindGroup label={t(group.label)}>
              <For each={group.kinds}>
                {(kind) => (
                  <RetentionRow title={t(KIND_LABELS[kind])} note={t(KIND_NOTES[kind])}>
                    <Switch
                      aria-label={t(KIND_LABELS[kind])}
                      checked={included(kind)}
                      onChange={(on: boolean) =>
                        edit((policy) => {
                          policy.kinds = RETENTION_KINDS.filter((other) =>
                            other === kind ? on : policy.kinds.includes(other),
                          );
                        })
                      }
                    />
                  </RetentionRow>
                )}
              </For>
            </KindGroup>
          )}
        </For>
      </Show>
      <Show when={draft().enabled || state.error}>
        <div class="storage-retention-footer">
          <Show when={!state.review && state.error} fallback={<span role="status">{summary()}</span>}>
            {(error) => <span role="alert">{error()}</span>}
          </Show>
          <Show when={changed()}>
            <div class="storage-retention-actions">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  show(copy(props.policy));
                  focusSwitch();
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={draft().kinds.length === 0 || !preview()}
                onClick={() =>
                  setState((next) => {
                    next.review = true;
                    next.error = null;
                  })
                }
              >
                {t("files.retention.review")}
              </Button>
            </div>
          </Show>
        </div>
      </Show>
      <ConfirmDialog
        open={state.review}
        initialFocus="cancel"
        tone="default"
        icon={<CalendarClock />}
        title={t(props.policy.enabled ? "files.retention.changeTitle" : "files.retention.startTitle")}
        description={t("files.retention.confirmDescription")}
        confirmLabel={props.policy.enabled ? t("common.save") : t("files.retention.start")}
        error={state.error ?? undefined}
        onCancel={() =>
          setState((next) => {
            next.review = false;
            next.error = null;
          })
        }
        onConfirm={save}
      >
        <Show when={preview()}>
          {(shown) => <ReviewList preview={shown()} fileSize={format.fileSize(shown().fileBytes)} />}
        </Show>
      </ConfirmDialog>
    </section>
  );
}

export function RetentionLoadError(): JSX.Element {
  const { t } = useText();
  const heading = createUniqueId();
  return (
    <section class="storage-section" aria-labelledby={heading}>
      <h3 id={heading} class="storage-section-heading">
        {t("files.retention.title")}
      </h3>
      <div class="storage-message" role="alert">
        <TriangleAlert class="storage-message-icon" aria-hidden="true" />
        <p class="storage-message-title">{t("files.retention.loadFailed")}</p>
      </div>
    </section>
  );
}

function RetentionRow(props: { title: string; note: string; children: JSX.Element }) {
  return (
    <li class="storage-cleanup-row">
      <span class="storage-row-copy">
        <span class="storage-row-title">{props.title}</span>
        <span class="storage-row-meta">{props.note}</span>
      </span>
      {props.children}
    </li>
  );
}

function KindGroup(props: { label: string; children: JSX.Element }) {
  const id = createUniqueId();
  return (
    <div class="storage-retention-group">
      <span id={id} class="storage-retention-group-label">
        {props.label}
      </span>
      <ul class="storage-rows" aria-labelledby={id}>
        {props.children}
      </ul>
    </div>
  );
}

function ReviewList(props: { preview: RetentionPreview; fileSize: string }) {
  const { t } = useText();
  const lines = (counts: RetentionCounts) =>
    RETENTION_KINDS.flatMap((kind) => (counts[kind] > 0 ? [t(KIND_COUNTS[kind], { count: counts[kind] })] : []));
  const deleted = () => [
    ...lines(props.preview.delete),
    ...(props.preview.files > 0
      ? [t("files.retention.reviewFiles", { count: props.preview.files, size: props.fileSize })]
      : []),
  ];
  return (
    <div class="storage-retention-review">
      <ReviewGroup
        icon={<Archive aria-hidden="true" />}
        title={t("files.retention.reviewArchive")}
        lines={lines(props.preview.archive)}
      />
      <ReviewGroup
        icon={props.preview.files > 0 ? <Paperclip aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
        title={t("files.retention.reviewDelete")}
        lines={deleted()}
      />
      <Show when={total(props.preview.archive) + total(props.preview.delete) === 0}>
        <span>{t("files.retention.reviewNothing")}</span>
      </Show>
    </div>
  );
}

function ReviewGroup(props: { icon: JSX.Element; title: string; lines: string[] }) {
  return (
    <Show when={props.lines.length}>
      <div class="storage-retention-review-group">
        {props.icon}
        <div>
          <strong>{props.title}</strong>
          <ul>
            <For each={props.lines}>{(line) => <li>{line}</li>}</For>
          </ul>
        </div>
      </div>
    </Show>
  );
}

function PeriodSelect(props: {
  policy: RetentionPolicy;
  period: Period;
  onEdit: (change: (policy: RetentionPolicy) => void) => void;
}) {
  const { t } = useText();
  const [custom, setCustom] = createSignal<string | null>(null);
  let trigger: HTMLButtonElement | undefined;
  let opensCustom = false;
  const name = () => t(PERIOD_LABELS[props.period]);
  const value = () => props.policy[props.period];
  const least = () =>
    props.period === "deleteDays" && retentionArchives(props.policy) ? props.policy.archiveDays + 1 : 1;
  const options = createMemo(
    () => {
      const days = new Set([...PRESETS.filter((preset) => preset >= least()), value()]);
      return [...[...days].sort((left, right) => left - right).map(String), CUSTOM];
    },
    { equals: (left, right) => left.join() === right.join() },
  );
  const label = (option: string) =>
    option === CUSTOM ? t("files.retention.custom") : t("routine.days.count", { count: Number(option) });
  const save = (days: number) =>
    props.onEdit((policy) => {
      policy[props.period] = days;
    });

  return (
    <>
      <Select<string>
        class="settings-modal-select"
        options={options()}
        optionTextValue={label}
        value={String(value())}
        placement="bottom-end"
        onChange={(next) => {
          if (next === CUSTOM) opensCustom = true;
          else if (next !== null && Number(next) !== value()) save(Number(next));
        }}
        itemComponent={(item) => <SelectItem item={item.item}>{label(item.item.rawValue)}</SelectItem>}
      >
        <SelectTrigger
          ref={(element: HTMLButtonElement) => {
            trigger = element;
          }}
          size="sm"
          aria-label={t("files.retention.periodValue", { name: name(), value: label(String(value())) })}
        >
          <SelectValue<string>>{() => label(String(value()))}</SelectValue>
        </SelectTrigger>
        <SelectContent
          onCloseAutoFocus={(event) => {
            if (!opensCustom) return;
            opensCustom = false;
            event.preventDefault();
            requestAnimationFrame(() => setCustom(String(value())));
          }}
        />
      </Select>
      <CustomDays
        name={name()}
        least={least()}
        most={props.period === "archiveDays" ? MAX_RETENTION_DAYS - 1 : MAX_RETENTION_DAYS}
        value={custom()}
        onValueChange={setCustom}
        onSave={save}
        anchor={() => trigger}
      />
    </>
  );
}

function CustomDays(props: {
  name: string;
  least: number;
  most: number;
  value: string | null;
  onValueChange: (value: string | null) => void;
  onSave: (days: number) => void;
  anchor: () => HTMLElement | undefined;
}) {
  const { t, format } = useText();
  let input: HTMLInputElement | undefined;
  const days = () => {
    const text = (props.value ?? "").trim();
    const parsed = /^\d+$/.test(text) ? Number(text) : 0;
    return isRetentionDays(parsed) && parsed >= props.least && parsed <= props.most ? parsed : undefined;
  };
  function save() {
    const next = days();
    if (next === undefined) return;
    props.onValueChange(null);
    props.onSave(next);
  }
  return (
    <Popover.Root
      modal
      open={props.value !== null}
      onOpenChange={(open) => {
        if (!open) props.onValueChange(null);
      }}
      anchorRef={props.anchor}
      placement="bottom-end"
      gutter={6}
    >
      <Popover.Portal>
        <Popover.Content
          class="ui-popover-menu-surface plan-start-popover"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input?.focus({ preventScroll: true });
            input?.select();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            props.anchor()?.focus({ preventScroll: true });
          }}
        >
          <Popover.Title class="plan-start-popover-title">{props.name}</Popover.Title>
          <div class="plan-start-popover-controls">
            <Input
              ref={(element: HTMLInputElement) => {
                input = element;
              }}
              size="sm"
              type="text"
              inputmode="numeric"
              class="plan-start-amount"
              aria-label={t("files.retention.customInput", { name: props.name })}
              invalid={days() === undefined}
              value={props.value ?? ""}
              onValueChange={props.onValueChange}
              onKeyDown={(event: KeyboardEvent) => {
                if (event.key !== "Enter" || event.isComposing) return;
                event.preventDefault();
                save();
              }}
            />
            <span>{t("files.retention.customUnit")}</span>
          </div>
          <Popover.Description class="plan-start-popover-note" data-invalid={days() === undefined ? "" : undefined}>
            {t("files.retention.customRange", {
              min: format.number(props.least),
              max: format.number(props.most),
            })}
          </Popover.Description>
          <div class="plan-start-popover-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => props.onValueChange(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="button" size="sm" disabled={days() === undefined} onClick={save}>
              {t("common.save")}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
