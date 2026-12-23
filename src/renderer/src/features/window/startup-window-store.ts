import { isDynamicRecord, isNumber, isOneOf, isString, isValueArray } from "@openbot/contracts/runtime-values";
import {
  type DrawingBox,
  type DrawingMark,
  type DrawingSheet,
  MARK_NAMES,
  SHEET_NAMES,
  type WindowDrawing,
} from "@openbot/ui/features/account/window-drawing";

const STORAGE_KEY = "openbot:startup-window";
const VERSION = 1;
const MOST_SHEETS = 60;
const MOST_MARKS = 1000;
const LARGEST_SIZE = 20_000;
const CORNER = /^[\d.]+(?:px|%)(?:[ /]+[\d.]+(?:px|%))*$/;
const PICTURE =
  /^(?:data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+|openbot-(?:remote-)?(?:avatar|server-logo):\/\/[\w%.~?=&:/+-]+)$/;

export interface SavedWindow {
  serverId: string;
  drawing: WindowDrawing;
}

const forgottenServers = new Map<string, number>();
let forgottenAll = 0;

function decodeSize(value: unknown): number | null {
  return isNumber(value) && Number.isFinite(value) && Math.abs(value) <= LARGEST_SIZE ? value : null;
}

function decodeBox(value: unknown): DrawingBox | null {
  if (!isDynamicRecord(value)) return null;
  const x = decodeSize(value.x);
  const y = decodeSize(value.y);
  const width = decodeSize(value.width);
  const height = decodeSize(value.height);
  if (x === null || y === null || width === null || height === null || width < 0 || height < 0) return null;
  return { x, y, width, height };
}

function decodeMark(value: unknown): DrawingMark | null {
  if (!isDynamicRecord(value) || !isOneOf(MARK_NAMES, value.name)) return null;
  const box = decodeBox(value.box);
  if (!box) return null;
  const mark: DrawingMark = { name: value.name, box };
  if (isNumber(value.tint)) mark.tint = value.tint;
  if (isString(value.picture) && PICTURE.test(value.picture)) mark.picture = value.picture;
  if (isString(value.corner) && CORNER.test(value.corner)) mark.corner = value.corner;
  return mark;
}

function decodeAll<T>(value: unknown, most: number, decode: (item: unknown, index: number) => T | null): T[] | null {
  if (!isValueArray(value) || value.length > most) return null;
  const decoded: T[] = [];
  for (const [index, item] of value.entries()) {
    const next = decode(item, index);
    if (next === null) return null;
    decoded.push(next);
  }
  return decoded;
}

function decodeSheet(value: unknown, index: number): DrawingSheet | null {
  if (!isDynamicRecord(value) || !isOneOf(SHEET_NAMES, value.name)) return null;
  const box = decodeBox(value.box);
  const height = decodeSize(value.height);
  const marks = decodeAll(value.marks, MOST_MARKS, decodeMark);
  if (!box || height === null || !marks || !isString(value.corner) || !CORNER.test(value.corner)) return null;
  const sheet: DrawingSheet = { name: value.name, box, height, corner: value.corner, marks };
  if (value.above === undefined) return sheet;
  const above = decodeSize(value.above);
  if (above === null || !Number.isInteger(above) || above < 0 || above >= index) return null;
  return { ...sheet, above };
}

function decodeSavedWindow(value: unknown): SavedWindow | null {
  if (!isDynamicRecord(value) || value.version !== VERSION || !isString(value.serverId)) return null;
  const width = decodeSize(value.width);
  const height = decodeSize(value.height);
  const sheets = decodeAll(value.sheets, MOST_SHEETS, decodeSheet);
  if (!width || !height || width < 0 || height < 0 || !sheets?.length) return null;
  return { serverId: value.serverId, drawing: { width, height, sheets } };
}

export function readSavedWindow(): SavedWindow | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? decodeSavedWindow(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

export function timesForgotten(serverId: string): number {
  return forgottenAll + (forgottenServers.get(serverId) ?? 0);
}

export function saveWindow({ serverId, drawing }: SavedWindow): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, serverId, ...drawing }));
  } catch {}
}

export function forgetSavedWindow(serverId?: string): void {
  if (serverId === undefined) forgottenAll += 1;
  else forgottenServers.set(serverId, (forgottenServers.get(serverId) ?? 0) + 1);
  if (serverId !== undefined && readSavedWindow()?.serverId !== serverId) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function keepSavedWindow(serverIds: readonly string[]): void {
  const saved = readSavedWindow();
  if (saved && !serverIds.includes(saved.serverId)) forgetSavedWindow(saved.serverId);
}
