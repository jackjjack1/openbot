import {
  CLIENT_COMPUTER_LIMITS,
  type ClientComputerCommand,
} from "@openbot/contracts/team-protocol/client-computer-v1";
import type { AppTranslate, TranslatedLocale } from "@openbot/i18n";
import { Effect } from "effect";
import { type Dialog, type NativeImage, nativeImage, type Shell } from "electron";
import type { ScreenCaptureFailed } from "../backend/agent/screen-capture";
import { showComputerApproval } from "./client-computer-approval-window";
import type {
  ClientComputerApprovalRequest,
  ClientComputerDevice,
  ClientComputerImage,
} from "./client-computer-client";
import type { ComputerUseImage } from "./client-computer-use";

const IMAGE_STEPS = [
  { side: 1600, quality: 80 },
  { side: 1600, quality: 60 },
  { side: 1280, quality: 60 },
  { side: 1024, quality: 50 },
  { side: 800, quality: 45 },
] as const;

function encodeComputerImage(image: NativeImage): ClientComputerImage | null {
  if (image.isEmpty()) return null;
  const size = image.getSize();
  for (const step of IMAGE_STEPS) {
    const scale = Math.min(1, step.side / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const sized = scale < 1 ? image.resize({ width, height, quality: "good" }) : image;
    const base64 = sized.toJPEG(step.quality).toString("base64");
    if (base64.length <= CLIENT_COMPUTER_LIMITS.image) return { base64, width, height };
  }
  return null;
}

const COMPUTER_USE_QUALITIES = [80, 65, 50, 40] as const;

export function encodeComputerUseImage(data: Buffer): ComputerUseImage | null {
  const image = nativeImage.createFromBuffer(data);
  if (image.isEmpty()) return null;
  const source = image.getSize();
  for (const quality of COMPUTER_USE_QUALITIES) {
    const base64 = image.toJPEG(quality).toString("base64");
    if (base64.length <= CLIENT_COMPUTER_LIMITS.image)
      return {
        base64,
        width: source.width,
        height: source.height,
        sourceWidth: source.width,
        sourceHeight: source.height,
      };
  }
  const resized = encodeComputerImage(image);
  return resized ? { ...resized, sourceWidth: source.width, sourceHeight: source.height } : null;
}

function approvalDetail(t: AppTranslate, command: ClientComputerCommand): string {
  switch (command.kind) {
    case "run":
      return t("server.computer.approve.run", {
        command: command.command,
        folder: command.cwd ?? "~",
      });
    case "read_file":
      return t("server.computer.approve.readFile", { path: command.path });
    case "write_file":
      return t(command.append ? "server.computer.approve.appendFile" : "server.computer.approve.writeFile", {
        path: command.path,
        text: command.text,
      });
    case "list_directory":
      return t("server.computer.approve.listDirectory", { path: command.path });
    case "open":
      return t("server.computer.approve.open", { target: command.target });
    case "screenshot":
      return t("server.computer.approve.screenshot");
    case "rename":
      return t("server.computer.approve.rename", { name: command.name });
    case "computer_use":
      return t("server.computer.approve.computerUse", {
        tool: command.tool,
        arguments: JSON.stringify(command.arguments),
      });
    case "computer_tools":
      return t("server.computer.approve.computerUse", { tool: command.tool ?? "", arguments: "" });
  }
}

export interface ClientComputerDeviceOptions {
  dialog: Pick<Dialog, "showMessageBox">;
  shell: Pick<Shell, "openExternal" | "openPath">;
  captureScreen: () => Effect.Effect<{ png: Uint8Array }, ScreenCaptureFailed>;
  locale: () => TranslatedLocale;
  translate: () => AppTranslate;
  attention: () => void;
}

export function electronComputerDevice(options: ClientComputerDeviceOptions): ClientComputerDevice {
  return {
    async approve(request: ClientComputerApprovalRequest, signal: AbortSignal) {
      if (signal.aborted) return "deny";
      const t = options.translate();
      options.attention();
      const title = t("server.computer.approve.title");
      const answer = await showComputerApproval({
        title,
        locale: options.locale(),
        message: t("server.computer.approve.message", { agent: request.agentName, server: request.serverName }),
        detail: approvalDetail(t, request.command),
        scrollDown: t("common.scrollDown"),
        buttons: {
          deny: t("server.computer.approve.deny"),
          allow: t("server.computer.approve.allow"),
          always: t("server.computer.approve.always"),
        },
        signal,
      }).catch(() => null);
      if (signal.aborted) return "deny";
      if (answer !== null) return answer;
      await options.dialog.showMessageBox({
        type: "warning",
        title,
        message: t("prompt.approval.answerFailed"),
        buttons: [t("server.computer.approve.deny")],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        signal,
      });
      return "deny";
    },
    screenshot: () =>
      options.captureScreen().pipe(
        Effect.mapError((error) => new Error(error.reason)),
        Effect.flatMap((capture) => {
          const image = encodeComputerImage(nativeImage.createFromBuffer(Buffer.from(capture.png)));
          return image === null ? Effect.fail(new Error("The screenshot is empty.")) : Effect.succeed(image);
        }),
      ),
    async imageFile(file: string) {
      return encodeComputerImage(nativeImage.createFromPath(file));
    },
    async open(target: string) {
      if (URL.canParse(target) && /^(https?|mailto):$/u.test(new URL(target).protocol)) {
        await options.shell.openExternal(target);
        return;
      }
      const failure = await options.shell.openPath(target);
      if (failure) throw new Error(failure);
    },
  };
}
