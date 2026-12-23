const MAX_EARLY_CANDIDATES = 64;
const pending = new WeakMap<RTCPeerConnection, RTCIceCandidateInit[]>();

export function expectRemoteDescription(connection: RTCPeerConnection): void {
  pending.set(connection, []);
}

export function queueEarlyIceCandidate(connection: RTCPeerConnection, candidate: RTCIceCandidateInit): boolean {
  const candidates = pending.get(connection);
  if (!candidates) return false;
  if (candidates.length < MAX_EARLY_CANDIDATES) candidates.push(candidate);
  return true;
}

export function hasEarlyIceCandidates(connection: RTCPeerConnection): boolean {
  return Boolean(pending.get(connection)?.length);
}

export function takeEarlyIceCandidates(connection: RTCPeerConnection): RTCIceCandidateInit[] {
  const candidates = pending.get(connection);
  pending.delete(connection);
  return candidates ?? [];
}
