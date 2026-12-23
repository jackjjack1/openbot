import { create } from "zustand";

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SendRecipients {
  first: string;
  more: number;
}

export type EmailSendStatus =
  | { kind: "sending"; id: number; serverId: string; recipients: SendRecipients; endsAt: number }
  | { kind: "sent"; id: number; serverId: string; recipients: SendRecipients };

export interface EmailSendFlight {
  id: number;
  serverId: string;
  from: WindowRect;
  recipient: string;
  subject: string;
}

export type FlightTarget = () => Promise<WindowRect | null>;

interface SendStatusState {
  status: EmailSendStatus | null;
  flight: EmailSendFlight | null;
  landed: number | null;
  undo: ((id: number) => void) | null;
}

export const useEmailSendStatus = create<SendStatusState>(() => ({
  status: null,
  flight: null,
  landed: null,
  undo: null,
}));

const SENT_SHOWN_MS = 2_400;
const FLIGHT_LIMIT_MS = 2_000;

let lastId = 0;
let sentTimer: ReturnType<typeof setTimeout> | undefined;
let flightTimer: ReturnType<typeof setTimeout> | undefined;
const targets: { serverId: string; measure: FlightTarget }[] = [];

export function nextSendId() {
  lastId += 1;
  return lastId;
}

export function recipientsOf(addresses: readonly string[]): SendRecipients {
  return { first: addresses[0] ?? "", more: Math.max(0, addresses.length - 1) };
}

export function startFlight(flight: EmailSendFlight): void {
  clearTimeout(flightTimer);
  useEmailSendStatus.setState({ flight, landed: null });
  flightTimer = setTimeout(() => landFlight(flight.id), FLIGHT_LIMIT_MS);
}

export function landFlight(id: number): void {
  const { flight, landed } = useEmailSendStatus.getState();
  if (landed === id && flight?.id !== id) return;
  useEmailSendStatus.setState({ landed: id, ...(flight?.id === id ? { flight: null } : {}) });
}

export function showSending(status: Extract<EmailSendStatus, { kind: "sending" }>, undo: (id: number) => void): void {
  clearTimeout(sentTimer);
  useEmailSendStatus.setState({ status, undo });
}

export function showSent(id: number): void {
  const { status } = useEmailSendStatus.getState();
  if (status?.id !== id || status.kind !== "sending") return;
  useEmailSendStatus.setState({
    status: { kind: "sent", id, serverId: status.serverId, recipients: status.recipients },
  });
  clearTimeout(sentTimer);
  sentTimer = setTimeout(() => clearSendStatus(id), SENT_SHOWN_MS);
}

export function clearSendStatus(id: number): void {
  const { status, flight } = useEmailSendStatus.getState();
  useEmailSendStatus.setState({
    ...(status?.id === id ? { status: null } : {}),
    ...(flight?.id === id ? { flight: null } : {}),
  });
}

export function registerFlightTarget(serverId: string, measure: FlightTarget): () => void {
  const entry = { serverId, measure };
  targets.push(entry);
  return () => {
    const index = targets.indexOf(entry);
    if (index !== -1) targets.splice(index, 1);
  };
}

export function flightTarget(serverId: string): FlightTarget | null {
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const entry = targets[index];
    if (entry?.serverId === serverId) return entry.measure;
  }
  return null;
}
