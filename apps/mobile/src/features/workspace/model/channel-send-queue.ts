type SentData = string | ArrayBuffer | ArrayBufferView;

interface SendChannel {
  send(data: SentData): void;
}

const encoder = new TextEncoder();

const sentBytes = (data: SentData) => (typeof data === "string" ? encoder.encode(data) : data).byteLength;

export function countQueuedBytes<Channel extends SendChannel>(channel: Channel): Channel {
  const send: (data: SentData) => void = channel.send.bind(channel);
  let queued = 0;
  return Object.defineProperties(channel, {
    _bufferedAmount: {
      configurable: true,
      get: () => queued,
      set: (drained: number) => {
        queued = Math.max(0, queued - drained);
      },
    },
    send: {
      configurable: true,
      value: (data: SentData) => {
        send(data);
        queued += sentBytes(data);
      },
    },
  });
}
