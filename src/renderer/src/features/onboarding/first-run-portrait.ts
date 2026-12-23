import { type OpenBotFelt, openBotFelt } from "@norbert_bodziony/bloub/openbot";
import { OPENBOT_MARK } from "@norbert_bodziony/bloub/openbot/appearance";
import type { AvatarImageInput } from "@openbot/contracts/ipc";

let portrait: Promise<OpenBotFelt | undefined> | undefined;

function loadOpenBotPortrait() {
  portrait ??= openBotFelt().catch(() => {
    portrait = undefined;
    return undefined;
  });
  return portrait;
}

export async function firstRunPortrait(): Promise<AvatarImageInput | undefined> {
  const { size, corner, color, ink, eyes, stroke } = OPENBOT_MARK;
  const inset = size / 8;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size + inset * 2;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.translate(inset, inset);
  context.imageSmoothingQuality = "high";
  const felt = await loadOpenBotPortrait();
  if (felt) {
    for (const piece of [felt.body, ...felt.eyes]) {
      context.drawImage(piece.image, piece.x, piece.y, piece.size, piece.size);
    }
  } else {
    context.fillStyle = color;
    context.roundRect(0, 0, size, size, corner);
    context.fill();
    context.strokeStyle = ink;
    context.lineWidth = stroke;
    context.lineCap = context.lineJoin = "round";
    context.stroke(new Path2D(`M${eyes.left} M${eyes.right}`));
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.95));
  if (!blob) return;
  return { mimeType: "image/webp", bytes: new Uint8Array(await blob.arrayBuffer()) };
}
