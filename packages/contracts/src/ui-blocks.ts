import { parseHealthRequest, type UiBlockHealthRequest } from "./health";
import { INPUT_LIMITS } from "./input-limits";
import { integerInRange, isBoundedString, isIdentifier } from "./ipc-bounded-values";
import type { AgentPromptQuestion, ConversationMessageSender } from "./ipc-conversation-messages";
import { VAULT_CARD_BRANDS, VAULT_TEXT_LIMIT, type VaultCardBrand } from "./ipc-vault";
import { type DynamicRecord, isBoolean, isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const UI_BLOCK_VERSION = 1;
export const UI_BLOCK_TYPES = ["confirm", "quick_replies", "choice", "form"] as const;
export const UI_BLOCK_STATUSES = ["pending", "answered", "expired", "closed"] as const;
export const UI_ACTION_STYLES = ["primary", "secondary", "ghost", "danger"] as const;
export const UI_VAULT_REQUEST_KINDS = ["login", "card", "contact"] as const;
export type UiBlockType = (typeof UI_BLOCK_TYPES)[number];
export type UiBlockStatus = (typeof UI_BLOCK_STATUSES)[number];
export type UiActionStyle = (typeof UI_ACTION_STYLES)[number];
export type UiVaultRequestKind = (typeof UI_VAULT_REQUEST_KINDS)[number];

export const UI_BLOCK_LIMITS = {
  specJson: 64_000,
  responseJson: 16_000,
  actions: 4,
  confirmFields: 8,
  quickReplies: 8,
  choiceOptions: 20,
  formFields: 20,
  segmentedOptions: 6,
  selectOptions: 50,
  id: 64,
  timestamp: 160,
  holdMinMs: 400,
  holdMaxMs: 3_000,
  title: 200,
  text: 2_000,
  outcome: 300,
  label: 120,
  meta: 60,
  preview: 8_000,
  fieldValue: 8_000,
} as const;

export const UI_BLOCK_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/u;
export const UI_CHOICE_QUESTION_ID = "choice";
export const UI_CHOICE_VALUES_KEY = "selected";
export const UI_QUICK_REPLIES_QUESTION_ID = "reply";
export const UI_CONFIRM_ACTION_QUESTION_ID = "action";
export const UI_CONFIRM_PREVIEW_ANSWER_ID = "_preview";
export const UI_CONFIRM_EDIT_ACTION_ID = "edit_preview";
export const UI_BLOCK_TEXT_ACTION_ID = "_text";
export const UI_BLOCK_SUBMIT_ACTION_ID = "submit";
export const UI_HEALTH_FIELD_ID = "health";
export const UI_API_KEY_SCOPE_FIELD_ID = "scope";
export const UI_LOCATION_FIELD_ID = "location";

export interface UiOption {
  id: string;
  label: string;
}
export interface UiChoiceOption extends UiOption {
  meta?: string;
  selected?: boolean;
}
export interface UiAction extends UiOption {
  style?: UiActionStyle;
  confirm?: boolean;
}

export interface UiQuickRepliesBlock {
  type: "quick_replies";
  options: UiOption[];
  title?: string;
  allowText?: boolean;
}

interface Submission {
  title: string;
  submit?: string;
}

export interface UiChoiceBlock extends Submission {
  type: "choice";
  options: UiChoiceOption[];
  multiple?: boolean;
}

interface FieldInput {
  id: string;
  value?: string;
  required?: boolean;
}
export interface UiFormDateField extends FieldInput {
  kind: "date";
  label: string;
}
export interface UiFormOptionsField extends FieldInput {
  kind: "select" | "segmented";
  options: string[];
  label?: string;
}
export interface UiFormTextField extends FieldInput {
  kind: "text" | "textarea";
  label: string;
  secret?: boolean;
  placeholder?: string;
}
export type UiFormField = UiFormDateField | UiFormOptionsField | UiFormTextField;
export interface UiFormBlock extends Submission {
  type: "form";
  fields: UiFormField[];
}

export interface UiConfirmSelectField {
  select: string;
  options: string[];
  label: string;
}
export interface UiConfirmValueField {
  value: string;
  label: string;
}
export type UiConfirmField = UiConfirmSelectField | UiConfirmValueField;
export interface UiConfirmBlock {
  type: "confirm";
  title: string;
  actions: UiAction[];
  fields?: UiConfirmField[];
  preview?: string;
  danger?: boolean;
  confirmHold?: number;
}

export type UiBlockSpec = UiFormBlock | UiChoiceBlock | UiQuickRepliesBlock | UiConfirmBlock;
export type UiBlockValue = string | string[];
export interface UiBlockResponse {
  actionId: string;
  text?: string;
  values?: Record<string, UiBlockValue>;
}
export interface UiBlockAutoAnswer {
  at: string;
  actionId: string;
  allowed?: boolean;
  done?: boolean;
}
export interface UiBlockState {
  status: UiBlockStatus;
  autoAnswer?: UiBlockAutoAnswer;
  response?: UiBlockResponse;
  outcome?: string;
  respondedAt?: string;
  respondedBy?: ConversationMessageSender;
}

export const UI_VAULT_REQUEST_FIELDS = {
  login: ["website", "username", "password"],
  card: ["label", "nameOnCard", "number", "expiry", "securityCode"],
  contact: ["label", "fullName", "address", "address2", "city", "region", "postalCode", "country", "phone", "email"],
} as const satisfies Record<UiVaultRequestKind, readonly string[]>;
export type UiVaultRequestField<Kind extends UiVaultRequestKind = UiVaultRequestKind> =
  (typeof UI_VAULT_REQUEST_FIELDS)[Kind][number];
export const UI_VAULT_SECRET_FIELDS: readonly UiVaultRequestField[] = ["password", "number", "securityCode"];
export interface UiVaultSavedItem {
  id: string;
  name: string;
  last4?: string;
  brand?: VaultCardBrand;
}
export interface UiBlockVaultRequest {
  kind: UiVaultRequestKind;
  saved?: UiVaultSavedItem;
}
export interface ConversationUiBlock {
  version: typeof UI_BLOCK_VERSION;
  blockId: string;
  spec: UiBlockSpec;
  state: UiBlockState;
  vault?: UiBlockVaultRequest;
  health?: UiBlockHealthRequest;
  location?: true;
  apiKey?: true;
  adminActionIds?: string[];
}

const limits = UI_BLOCK_LIMITS;
const blockTypes: ReadonlySet<unknown> = new Set(UI_BLOCK_TYPES);
const protocolAliases = new Set(["botId", "senderBotId", "recipientBotId", "recipientBotIds"]);

export function isUiBlockId(value: unknown): value is string {
  return isString(value) && !value.startsWith("_") && UI_BLOCK_ID_PATTERN.test(value) && !protocolAliases.has(value);
}
export function isUiBlockType(value: unknown): value is UiBlockType {
  return blockTypes.has(value);
}
export function isSecretFormField(field: UiFormField): boolean {
  if (field.kind !== "text") return false;
  return field.secret === true;
}

function read<T>(parse: () => T): T | null {
  try {
    return parse();
  } catch {
    return null;
  }
}
function accepts<T>(input: unknown, decode: (raw: unknown) => T | null): input is T {
  return decode(input) !== null;
}
function requireValid(condition: boolean): asserts condition {
  if (!condition) throw new TypeError();
}
function record(input: unknown, size?: number): DynamicRecord {
  requireValid(isDynamicRecord(input));
  if (size !== undefined) requireValid(JSON.stringify(input).length <= size);
  return input;
}
function stringValue(raw: unknown, max: number, allowEmpty = false): string {
  requireValid(isBoundedString(raw, max) && (allowEmpty || raw.trim().length > 0));
  return raw;
}
function idValue(raw: unknown): string {
  requireValid(isUiBlockId(raw));
  return raw;
}
function copyFlag<K extends string>(raw: DynamicRecord, target: Partial<Record<K, boolean>>, key: K): void {
  const value = raw[key];
  if (value === undefined) return;
  requireValid(isBoolean(value));
  target[key] = value;
}

function unpack<T>(input: unknown, limit: number, parse: (item: unknown) => T, minimum = 1): T[] {
  requireValid(Array.isArray(input) && input.length >= minimum && input.length <= limit);
  return Array.from(input, parse);
}
function folded(label: string): string {
  return label.trim().toLowerCase();
}
function distinct(keys: string[]): void {
  requireValid(new Set(keys).size === keys.length);
}
function labels(input: unknown, limit: number): string[] {
  const names = unpack(input, limit, (item) => stringValue(item, limits.label));
  distinct(names.map(folded));
  return names;
}
function options<T extends UiOption>(
  input: unknown,
  limit: number,
  extend: (opt: UiOption, raw: DynamicRecord) => T,
): T[] {
  const items = unpack(input, limit, (entry) => {
    const raw = record(entry);
    return extend({ id: idValue(raw.id), label: stringValue(raw.label, limits.label) }, raw);
  });
  distinct(items.map((item) => item.id));
  distinct(items.map((item) => folded(item.label)));
  return items;
}
function action(option: UiOption, input: DynamicRecord): UiAction {
  const result: UiAction = option;
  if (input.style !== undefined) {
    requireValid(isOneOf(UI_ACTION_STYLES, input.style));
    result.style = input.style;
  }
  copyFlag(input, result, "confirm");
  return result;
}
function choice(option: UiOption, input: DynamicRecord): UiChoiceOption {
  const result: UiChoiceOption = option;
  if (input.meta !== undefined) result.meta = stringValue(input.meta, limits.meta);
  copyFlag(input, result, "selected");
  return result;
}
function reviewField(input: unknown): UiConfirmField {
  const raw = record(input);
  const label = stringValue(raw.label, limits.label);
  if (raw.select === undefined) return { label, value: stringValue(raw.value, limits.text, true) };
  return { label, select: idValue(raw.select), options: labels(raw.options, limits.selectOptions) };
}
function calendarDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) return false;
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day);
}
function inputField(input: unknown): UiFormField {
  const raw = record(input);
  const id = idValue(raw.id);
  const { kind, value } = raw;
  let field: UiFormField;
  if (kind === "select" || kind === "segmented") {
    const options = labels(raw.options, kind === "segmented" ? limits.segmentedOptions : limits.selectOptions);
    field = { id, kind, options };
    if (raw.label !== undefined) field.label = stringValue(raw.label, limits.label);
    if (value !== undefined) {
      requireValid(isString(value) && options.includes(value));
      field.value = value;
    }
  } else {
    const label = stringValue(raw.label, limits.label);
    if (kind === "date") {
      field = { id, kind, label };
      if (value !== undefined) {
        requireValid(isString(value) && calendarDay(value));
        field.value = value;
      }
    } else {
      requireValid(kind === "text" || kind === "textarea");
      field = { id, kind, label };
      if (raw.placeholder !== undefined) field.placeholder = stringValue(raw.placeholder, limits.label);
      if (value !== undefined) field.value = stringValue(value, limits.fieldValue, true);
      copyFlag(raw, field, "secret");
      if (field.secret) requireValid(isSecretFormField(field) && value === undefined);
    }
  }
  copyFlag(raw, field, "required");
  return field;
}

function parseSpec(input: unknown): UiBlockSpec {
  const raw = record(input, limits.specJson);
  const type = raw.type;
  requireValid(isUiBlockType(type));
  if (type === "quick_replies") {
    const spec: UiQuickRepliesBlock = { type, options: options(raw.options, limits.quickReplies, (item) => item) };
    if (raw.title !== undefined) spec.title = stringValue(raw.title, limits.title);
    copyFlag(raw, spec, "allowText");
    return spec;
  }
  const title = stringValue(raw.title, limits.title);
  if (type === "confirm") {
    const spec: UiConfirmBlock = { type, title, actions: options(raw.actions, limits.actions, action) };
    copyFlag(raw, spec, "danger");
    if (raw.confirmHold !== undefined) {
      requireValid(integerInRange(raw.confirmHold, limits.holdMinMs, limits.holdMaxMs));
      spec.confirmHold = raw.confirmHold;
    }
    if (raw.fields !== undefined) {
      spec.fields = unpack(raw.fields, limits.confirmFields, reviewField, 0);
      distinct([UI_CONFIRM_ACTION_QUESTION_ID, ...menuFields(spec).map(({ select }) => select)]);
    }
    if (raw.preview !== undefined) spec.preview = stringValue(raw.preview, limits.preview);
    return spec;
  }
  let spec: UiFormBlock | UiChoiceBlock;
  if (type === "form") {
    const fields = unpack(raw.fields, limits.formFields, inputField);
    distinct(fields.map((field) => field.id));
    spec = { type, title, fields };
  } else {
    spec = { type, title, options: options(raw.options, limits.choiceOptions, choice) };
    copyFlag(raw, spec, "multiple");
    if (!spec.multiple) requireValid(spec.options.filter((o) => o.selected).length <= 1);
  }
  if (raw.submit !== undefined) spec.submit = stringValue(raw.submit, limits.label);
  return spec;
}
export function normalizeUiBlockSpec(value: unknown): UiBlockSpec | null {
  return read(() => parseSpec(value));
}

function menuFields(spec: UiConfirmBlock): UiConfirmSelectField[] {
  return spec.fields?.filter((field) => "select" in field) ?? [];
}
function formValues(spec: UiFormBlock, submitted: DynamicRecord, stored: boolean): Record<string, string> {
  const values: Record<string, string> = {};
  const known = new Set(spec.fields.map((field) => field.id));
  requireValid(Object.keys(submitted).every((key) => known.has(key)));
  for (const field of spec.fields) {
    if (stored && isSecretFormField(field)) continue;
    const value = Object.hasOwn(submitted, field.id) ? submitted[field.id] : undefined;
    if (field.required) requireValid(value !== undefined && value !== "");
    if (value === undefined) continue;
    const text = stringValue(value, limits.fieldValue, true);
    if (text && field.kind === "date") requireValid(calendarDay(text));
    if (text && "options" in field) requireValid(field.options.includes(text));
    values[field.id] = text;
  }
  return values;
}
function parseResponse(spec: UiBlockSpec, input: unknown, stored: boolean): UiBlockResponse {
  const raw = record(input, limits.responseJson);
  const { actionId, text, values } = raw;
  if (actionId === UI_BLOCK_TEXT_ACTION_ID) {
    requireValid(values === undefined);
    return { actionId, text: stringValue(text, limits.fieldValue) };
  }
  requireValid(text === undefined && isUiBlockId(actionId));
  if (spec.type === "quick_replies") {
    requireValid(values === undefined && spec.options.some((o) => o.id === actionId));
    return { actionId };
  }
  if (spec.type === "confirm") {
    requireValid(spec.actions.some((o) => o.id === actionId));
    if (values === undefined) return { actionId };
    const menus = menuFields(spec);
    const picked: Record<string, string> = {};
    for (const [key, value] of Object.entries(record(values))) {
      const field = menus.find((item) => item.select === key);
      requireValid(isString(value) && field?.options.includes(value) === true);
      picked[key] = value;
    }
    return { actionId, values: picked };
  }
  requireValid(actionId === UI_BLOCK_SUBMIT_ACTION_ID);
  const submitted = values === undefined ? {} : record(values);
  if (spec.type === "form") return { actionId, values: formValues(spec, submitted, stored) };
  requireValid(Object.keys(submitted).length === 1);
  const selected = unpack(submitted[UI_CHOICE_VALUES_KEY], spec.multiple ? spec.options.length : 1, idValue);
  distinct(selected);
  requireValid(selected.every((id) => spec.options.some((o) => o.id === id)));
  return { actionId, values: { [UI_CHOICE_VALUES_KEY]: selected } };
}
export function validateUiBlockResponse(spec: UiBlockSpec, value: unknown): UiBlockResponse | null {
  return read(() => parseResponse(spec, value, false));
}

function restricted(spec: UiConfirmBlock, button: UiAction): boolean {
  return button.confirm === true || button.style === "danger" || (spec.danger === true && button.style === "primary");
}
export function uiBlockActionIsPrivileged(spec: UiBlockSpec, actionId: string): boolean {
  return spec.type === "confirm" && spec.actions.some((button) => button.id === actionId && restricted(spec, button));
}
export function uiBlockHasPrivilegedAction(spec: UiBlockSpec): boolean {
  return spec.type === "confirm" && spec.actions.some((button) => restricted(spec, button));
}
function parseSaved(input: unknown): UiVaultSavedItem {
  const { id, name, last4, brand } = record(input);
  requireValid(isIdentifier(id) && isBoundedString(name, VAULT_TEXT_LIMIT));
  const result: UiVaultSavedItem = { id, name };
  if (brand !== undefined) {
    requireValid(isOneOf(VAULT_CARD_BRANDS, brand));
    result.brand = brand;
  }
  if (last4 !== undefined) {
    requireValid(isString(last4) && /^\d{4}$/u.test(last4));
    result.last4 = last4;
  }
  return result;
}
function parseVault(input: unknown): UiBlockVaultRequest {
  const { kind, saved } = record(input);
  requireValid(isOneOf(UI_VAULT_REQUEST_KINDS, kind));
  return saved === undefined ? { kind } : { kind, saved: parseSaved(saved) };
}
function timer(spec: UiBlockSpec, input: unknown): UiBlockAutoAnswer {
  const raw = record(input);
  const actionId = idValue(raw.actionId);
  const at = stringValue(raw.at, limits.timestamp);
  requireValid(
    Number.isFinite(Date.parse(at)) && spec.type === "confirm" && spec.actions.some((item) => item.id === actionId),
  );
  const result: UiBlockAutoAnswer = { actionId, at };
  copyFlag(raw, result, "done");
  copyFlag(raw, result, "allowed");
  return result;
}
function parseState(spec: UiBlockSpec, input: unknown): UiBlockState {
  const { status, response, respondedBy, respondedAt, outcome, autoAnswer } = record(input);
  requireValid(isOneOf(UI_BLOCK_STATUSES, status));
  const state: UiBlockState = { status };
  if (response !== undefined) state.response = parseResponse(spec, response, true);
  else requireValid(status !== "answered");
  if (respondedBy !== undefined) {
    const { id, name } = record(respondedBy);
    requireValid(isIdentifier(id) && isBoundedString(name, INPUT_LIMITS.accountName));
    state.respondedBy = { id, name };
  }
  if (respondedAt !== undefined) state.respondedAt = stringValue(respondedAt, limits.timestamp);
  if (outcome !== undefined) state.outcome = stringValue(outcome, limits.outcome);
  if (autoAnswer !== undefined) state.autoAnswer = timer(spec, autoAnswer);
  return state;
}
export function normalizeConversationUiBlock(value: unknown): ConversationUiBlock | null {
  return read(() => {
    const raw = record(value);
    const version = raw.version;
    requireValid(version === UI_BLOCK_VERSION);
    const blockId = idValue(raw.blockId);
    const spec = parseSpec(raw.spec);
    const result: ConversationUiBlock = { version, blockId, spec, state: parseState(spec, raw.state) };
    if (raw.vault !== undefined) {
      requireValid(spec.type === "form");
      result.vault = parseVault(raw.vault);
    }
    if (spec.type === "form") {
      if (raw.apiKey === true) result.apiKey = true;
      if (raw.location === true) result.location = true;
      const health = parseHealthRequest(raw.health);
      if (health) result.health = health;
    }
    if (spec.type === "confirm" && Array.isArray(raw.adminActionIds)) {
      const listed: readonly unknown[] = raw.adminActionIds;
      const adminActionIds = spec.actions.flatMap(({ id }) => (listed.includes(id) ? [id] : []));
      if (adminActionIds.length > 0) result.adminActionIds = adminActionIds;
    }
    return result;
  });
}
export function isConversationUiBlock(input: unknown): input is ConversationUiBlock {
  return accepts(input, normalizeConversationUiBlock);
}

function shorten(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}
function prompt(
  id: string,
  title: string,
  question = title,
  choices: readonly (string | UiChoiceOption)[] = [],
  multi = false,
  isSecret = false,
): AgentPromptQuestion {
  const items = choices.map((item) =>
    isString(item) ? { label: item, description: "" } : { label: item.label, description: item.meta ?? "" },
  );
  const inline = items.length > 0 && items.length <= INPUT_LIMITS.promptOptions && !multi;
  const lines = inline ? [] : items.map((item) => `- ${item.label}${item.description ? ` (${item.description})` : ""}`);
  const body = lines.length ? `${question}\n\n${lines.join("\n")}` : question;
  return {
    id,
    header: shorten(title, INPUT_LIMITS.promptHeader),
    question: shorten(body, INPUT_LIMITS.promptQuestion),
    isSecret,
    options: inline ? items : null,
  };
}
function primaryKey(spec: UiBlockSpec): string {
  switch (spec.type) {
    case "form":
      return spec.fields[0]?.id ?? "";
    case "choice":
      return UI_CHOICE_QUESTION_ID;
    case "quick_replies":
      return UI_QUICK_REPLIES_QUESTION_ID;
    case "confirm":
      return UI_CONFIRM_ACTION_QUESTION_ID;
  }
}
export function uiBlockFallbackQuestions(spec: UiBlockSpec): AgentPromptQuestion[] {
  const key = primaryKey(spec);
  switch (spec.type) {
    case "choice":
      return [prompt(key, spec.title, spec.title, spec.options, spec.multiple)];
    case "quick_replies": {
      const title = spec.title ?? spec.options.map((option) => option.label).join(" / ");
      return [prompt(key, title, title, spec.options)];
    }
    case "form":
      return spec.fields.map((field) => {
        const title = field.label ?? field.id;
        const body = field.kind === "date" ? `${title} (YYYY-MM-DD)` : title;
        return prompt(field.id, title, body, "options" in field ? field.options : [], false, isSecretFormField(field));
      });
    case "confirm": {
      const rows = spec.fields
        ?.map((field) => `${field.label}: ${"value" in field ? field.value : field.options[0]}`)
        .join("\n");
      const body = [spec.title, rows, spec.preview].filter(Boolean).join("\n\n");
      const selections = menuFields(spec).map((field) => prompt(field.select, field.label, field.label, field.options));
      return [prompt(key, spec.title, body, spec.actions), ...selections];
    }
  }
}

type Answers = Readonly<Record<string, readonly string[]>>;
function given(answers: Answers, key: string): readonly string[] {
  const values = answers[key];
  return Array.isArray(values) ? values.filter((value) => value.trim().length > 0) : [];
}
function matchLabel(options: readonly string[], input: string): string | undefined {
  const target = folded(input);
  return options.find((label) => folded(label) === target);
}
function matchId(options: readonly UiOption[], input: string): string | undefined {
  const target = folded(input);
  return (
    options.find((item) => item.label === input.trim())?.id ??
    options.find((item) => folded(item.label) === target)?.id ??
    options.find((item) => item.id === input.trim())?.id
  );
}
function choiceIds(spec: UiChoiceBlock, answers: readonly string[]): string[] | null {
  const ids = new Set<string>();
  const separators = [/\n/u, /[,;]/u];
  function collect(text: string, level: number): boolean {
    if (!text.trim()) return true;
    const id = matchId(spec.options, text);
    if (id) {
      ids.add(id);
      return true;
    }
    const separator = separators[level];
    return separator !== undefined && text.split(separator).every((part) => collect(part, level + 1));
  }
  if (!answers.every((answer) => collect(answer, 0))) return null;
  return ids.size && (spec.multiple || ids.size === 1) ? Array.from(ids) : null;
}
function translate(spec: UiBlockSpec, answers: Answers): UiBlockResponse | null {
  const main = given(answers, primaryKey(spec));
  const actionId = UI_BLOCK_SUBMIT_ACTION_ID;
  if (spec.type === "choice") {
    const selected = choiceIds(spec, main);
    return selected ? { actionId, values: { [UI_CHOICE_VALUES_KEY]: selected } } : null;
  }
  const values: Record<string, string> = {};
  if (spec.type === "form") {
    for (const field of spec.fields) {
      const first = given(answers, field.id)[0];
      if (!first) continue;
      if ("options" in field) {
        const label = matchLabel(field.options, first);
        if (!label) return null;
        values[field.id] = label;
      } else values[field.id] = field.kind === "date" ? first.trim() : first;
    }
    return Object.keys(values).length ? { actionId, values } : null;
  }
  const first = main[0];
  if (!first) return null;
  const id = matchId(spec.type === "confirm" ? spec.actions : spec.options, first);
  if (!id) return null;
  if (spec.type === "confirm") {
    for (const field of menuFields(spec)) {
      const answer = given(answers, field.select)[0];
      if (!answer) continue;
      const label = matchLabel(field.options, answer);
      if (!label) return null;
      values[field.select] = label;
    }
  }
  return Object.keys(values).length ? { actionId: id, values } : { actionId: id };
}

export function uiBlockResponseFromAnswers(spec: UiBlockSpec, answers: Answers): UiBlockResponse | null {
  const response = translate(spec, answers);
  if (response && validateUiBlockResponse(spec, response)) return response;
  const questions = uiBlockFallbackQuestions(spec);
  const lines: string[] = [];
  let answered = false;
  for (const q of questions) {
    const values = given(answers, q.id);
    if (!values.length) continue;
    answered = true;
    if (q.isSecret) continue;
    lines.push(questions.length === 1 ? (answers[q.id]?.join("\n").trim() ?? "") : `${q.header}: ${values.join(", ")}`);
  }
  if (!answered) return null;
  return { actionId: UI_BLOCK_TEXT_ACTION_ID, text: shorten(lines.join("\n"), limits.fieldValue) };
}

export function uiConfirmPreviewEditable(spec: UiBlockSpec): boolean {
  return (
    spec.type === "confirm" &&
    spec.preview !== undefined &&
    spec.actions.some((action) => action.id === UI_CONFIRM_EDIT_ACTION_ID)
  );
}
export function uiConfirmPreviewEdit<Answer extends readonly string[]>(
  spec: UiBlockSpec,
  answers: Readonly<Record<string, Answer>>,
): { answers: Record<string, Answer>; preview?: string } | null {
  const { [UI_CONFIRM_PREVIEW_ANSWER_ID]: supplied, ...remaining } = answers;
  if (supplied === undefined) return { answers: remaining };
  const preview = supplied[0];
  if (
    spec.type !== "confirm" ||
    !uiConfirmPreviewEditable(spec) ||
    supplied.length !== 1 ||
    !isBoundedString(preview, limits.preview) ||
    !preview.trim()
  )
    return null;
  return preview === spec.preview ? { answers: remaining } : { answers: remaining, preview };
}
export function uiConfirmAnswersWithPreview(
  spec: UiBlockSpec,
  response: UiBlockResponse,
  preview: string | undefined,
): Record<string, string[]> {
  const result = uiBlockAnswersFromResponse(spec, response);
  if (spec.type !== "confirm" || preview === undefined || spec.preview === preview) return result;
  result[UI_CONFIRM_PREVIEW_ANSWER_ID] = [preview];
  return result;
}
function labelOf(options: UiOption[], id: string): string {
  return options.find((item) => item.id === id)?.label ?? id;
}
function chosenLabels(spec: UiChoiceBlock, response: UiBlockResponse): string[] {
  const chosen = response.values?.[UI_CHOICE_VALUES_KEY];
  return Array.isArray(chosen) ? chosen.map((id) => labelOf(spec.options, id)) : [];
}

function submittedFields(spec: UiFormBlock, values: UiBlockResponse["values"]) {
  if (!values) return [];
  return spec.fields.flatMap((field) => {
    const value = Object.hasOwn(values, field.id) && values[field.id];
    return value ? [{ field, value }] : [];
  });
}

export function uiBlockAnswersFromResponse(spec: UiBlockSpec, response: UiBlockResponse): Record<string, string[]> {
  const key = primaryKey(spec);
  const { actionId, values } = response;
  if (actionId === UI_BLOCK_TEXT_ACTION_ID) return { [key]: [response.text ?? ""] };
  switch (spec.type) {
    case "choice": {
      const names = chosenLabels(spec, response);
      return { [key]: spec.multiple ? [names.join("\n")] : names };
    }
    case "quick_replies":
      return { [key]: [labelOf(spec.options, actionId)] };
    case "confirm": {
      const answers: Record<string, string[]> = { [key]: [labelOf(spec.actions, actionId)] };
      for (const [id, value] of Object.entries(values ?? {})) answers[id] = [String(value)];
      return answers;
    }
    case "form":
      return Object.fromEntries(submittedFields(spec, values).map(({ field, value }) => [field.id, [String(value)]]));
  }
}
export function uiBlockOutcomeText(
  spec: UiBlockSpec,
  response: UiBlockResponse,
  formatList?: (items: readonly string[]) => string,
): string {
  const { actionId, values } = response;
  if (actionId === UI_BLOCK_TEXT_ACTION_ID) return shorten(response.text ?? "", limits.outcome);
  function format(value: UiBlockValue): string {
    if (isString(value)) return value;
    return formatList ? formatList(value) : value.join(", ");
  }
  let result: string;
  switch (spec.type) {
    case "quick_replies":
      result = labelOf(spec.options, actionId);
      break;
    case "choice":
      result = format(chosenLabels(spec, response));
      break;
    case "confirm": {
      result = labelOf(spec.actions, actionId);
      const details = format(Object.values(values ?? {}).map(format));
      if (details) result += ` · ${details}`;
      break;
    }
    case "form": {
      const lines = submittedFields(spec, values)
        .filter(({ field }) => !isSecretFormField(field))
        .map(({ field, value }) => `${field.label ?? field.id}: ${String(value)}`);
      result = format(lines);
    }
  }
  return shorten(result, limits.outcome);
}
