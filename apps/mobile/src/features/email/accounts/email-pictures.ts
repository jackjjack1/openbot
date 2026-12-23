import {
  EMAIL_PICTURE_TYPES,
  EMAIL_TEMPLATE_LIMITS,
  type EmailPictureType,
  type EmailTemplatePicture,
} from "@openbot/contracts/ipc";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useCallback } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { type QueryScope, queryKeys } from "@/features/workspace/model/query-keys";
import { readFileBase64 } from "@/shared/lib/read-file-base64";

export type PictureSlot = "logo" | "picture";

export interface PreparedPicture {
  type: EmailPictureType;
  data: string;
}

const PICTURE_SIDES: Record<PictureSlot, number> = { logo: 600, picture: 1200 };
const JPEG_QUALITY = 0.86;
const SHRINK_STEP = 0.8;
const ENCODE_TRIES = 6;

function pictureKey(scope: QueryScope, serverId: string, id: string) {
  return [...queryKeys.emailTemplates(scope, serverId), "picture", id] as const;
}

function pictureType(type: string | undefined): EmailPictureType | undefined {
  return EMAIL_PICTURE_TYPES.find((entry) => entry === type);
}

function pictureUri(picture: PreparedPicture): string {
  return `data:${picture.type};base64,${picture.data}`;
}

export function usePictureUri(serverId: string, host: MobileEmailHost | null, picture: EmailTemplatePicture | null) {
  const queryScope = useQueryScope();
  const id = picture?.id ?? "";
  const query = useQuery({
    queryKey: pictureKey(queryScope, serverId, id),
    enabled: host !== null && id !== "",
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      if (!host) throw new Error("Email is not available.");
      const result = await host.picture({ id });
      return result.ok ? pictureUri(result) : null;
    },
  });
  return picture ? (query.data ?? null) : null;
}

export function useRememberPicture(serverId: string): (id: string, picture: PreparedPicture) => void {
  const queryClient: QueryClient = useQueryClient();
  const queryScope = useQueryScope();
  return useCallback(
    (id: string, picture: PreparedPicture) =>
      queryClient.setQueryData(pictureKey(queryScope, serverId, id), pictureUri(picture)),
    [queryClient, queryScope, serverId],
  );
}

export async function pickEmailPicture(): Promise<ImagePicker.ImagePickerAsset | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  return result.canceled ? null : (result.assets[0] ?? null);
}

async function original(asset: ImagePicker.ImagePickerAsset, maxSide: number): Promise<PreparedPicture | null> {
  const type = pictureType(asset.mimeType);
  if (!type) return null;
  const file = new File(asset.uri);
  const size = file.exists ? file.size : null;
  if (size === null || size > EMAIL_TEMPLATE_LIMITS.pictureBytes) return null;
  const fits = Math.max(asset.width, asset.height) <= maxSide;
  if (!fits && type !== "image/gif") return null;
  return { type, data: await readFileBase64(file) };
}

async function encoded(
  uri: string,
  side: number,
  landscape: boolean,
  type: EmailPictureType,
): Promise<PreparedPicture | null> {
  const natives = new Set<{ release(): void }>();
  try {
    const base = ImageManipulator.manipulate(uri);
    natives.add(base);
    const context = base.resize(landscape ? { width: side } : { height: side });
    natives.add(context);
    const image = await context.renderAsync();
    natives.add(image);
    const saved = await image.saveAsync({
      format: type === "image/png" ? SaveFormat.PNG : SaveFormat.JPEG,
      compress: type === "image/png" ? 1 : JPEG_QUALITY,
    });
    const file = new File(saved.uri);
    const size = file.size;
    if (size > EMAIL_TEMPLATE_LIMITS.pictureBytes) {
      file.delete();
      return null;
    }
    const data = await readFileBase64(file);
    file.delete();
    return { type, data };
  } finally {
    for (const native of natives) native.release();
  }
}

export async function prepareEmailPicture(
  asset: ImagePicker.ImagePickerAsset,
  slot: PictureSlot,
): Promise<PreparedPicture | null> {
  const maxSide = PICTURE_SIDES[slot];
  const kept = await original(asset, maxSide).catch(() => null);
  if (kept) return kept;
  const types: EmailPictureType[] = slot === "logo" ? ["image/png", "image/jpeg"] : ["image/jpeg"];
  const landscape = asset.width >= asset.height;
  let side = Math.min(maxSide, Math.max(asset.width, asset.height, 1));
  for (let attempt = 0; attempt < ENCODE_TRIES; attempt += 1) {
    for (const type of types) {
      const prepared = await encoded(asset.uri, side, landscape, type).catch(() => null);
      if (prepared) return prepared;
    }
    side = Math.max(1, Math.round(side * SHRINK_STEP));
  }
  return null;
}
