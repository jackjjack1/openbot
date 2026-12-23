import { attachmentMimeTypeForName } from "@openbot/contracts/attachment-files";
import { type AttachmentSummary, EMAIL_LIMITS } from "@openbot/contracts/ipc";
import { MOBILE_ATTACHMENT_BYTES, type RemoteFileUpload } from "@openbot/team-client/remote-peer";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useToast } from "heroui-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { smallerPhoto } from "@/features/chat/model/smaller-photo";
import type { MobileEmailHost } from "@/features/email/api/email-host";
import { haptics } from "@/shared/lib/haptics";
import { readFileBase64 } from "@/shared/lib/read-file-base64";
import { useText } from "@/shared/lib/text";

export interface ComposeUpload {
  key: string;
  name: string;
  size: number;
}

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string | null;
}

export interface ComposeFiles {
  attached: AttachmentSummary[];
  uploads: ComposeUpload[];
  busy: boolean;
  choosePhotos: () => void;
  chooseFiles: () => void;
  remove: (file: AttachmentSummary) => void;
  take: () => AttachmentSummary[];
}

function safeName(name: string): string {
  return name.replace(/[/\\]/gu, "_");
}

function photoName(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.fileName) return asset.fileName;
  const extension = asset.uri.split(".").at(-1)?.toLowerCase();
  return asset.type === "video" ? `video.${extension ?? "mov"}` : `photo.${extension ?? "jpg"}`;
}

async function uploadOf(picked: PickedFile, size: number): Promise<RemoteFileUpload> {
  const name = safeName(picked.name);
  const mimeType = picked.mimeType ?? attachmentMimeTypeForName(name);
  if (size > MOBILE_ATTACHMENT_BYTES) return { name, mimeType, base64: "", file: { ref: picked.uri, size } };
  return { name, mimeType, base64: await readFileBase64(new File(picked.uri)) };
}

export function useComposeFiles(host: MobileEmailHost | null, initial: readonly AttachmentSummary[]): ComposeFiles {
  const { t, errorMessage } = useText();
  const { toast } = useToast();
  const [attached, setAttachedState] = useState<AttachmentSummary[]>(() => [...initial]);
  const [picking, setPicking] = useState(false);
  const [uploads, setUploadsState] = useState<ComposeUpload[]>([]);
  const attachedRef = useRef(attached);
  const uploadsRef = useRef(uploads);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;
  const setAttached = useCallback((next: AttachmentSummary[]) => {
    attachedRef.current = next;
    if (mounted.current) setAttachedState(next);
  }, []);
  const setUploads = useCallback((next: ComposeUpload[]) => {
    uploadsRef.current = next;
    if (mounted.current) setUploadsState(next);
  }, []);

  const failed = useCallback(
    (error: unknown) => {
      if (!mounted.current) return;
      void haptics.notification("error");
      toast.show({
        variant: "danger",
        label: t("mobile.emailCompose.attachFailed"),
        description: errorMessage(error, t("mobile.emailCompose.attachFailed")),
      });
    },
    [errorMessage, t, toast],
  );

  const addPicked = useCallback(
    async (files: readonly PickedFile[]) => {
      const current = hostRef.current;
      if (!mounted.current || !current || files.length === 0) return;
      const sized = files.map((file) => ({ file, size: new File(file.uri).size ?? 0 }));
      const held = [...attachedRef.current, ...uploadsRef.current];
      const bytes = [...held.map((entry) => entry.size), ...sized.map((entry) => entry.size)].reduce(
        (total, size) => total + size,
        0,
      );
      if (held.length + sized.length > EMAIL_LIMITS.sendFiles || bytes > EMAIL_LIMITS.sendBytes) {
        failed(new Error(t("error.email.tooLarge")));
        return;
      }
      const started = sized.map(({ file, size }) => {
        sequence.current += 1;
        return { file, size, upload: { key: `upload-${sequence.current}`, name: safeName(file.name), size } };
      });
      setUploads([...uploadsRef.current, ...started.map((entry) => entry.upload)]);
      for (const entry of started) {
        try {
          if (!mounted.current) return;
          const file = await uploadOf(entry.file, entry.size);
          if (!mounted.current) return;
          const added = await current.addFile(file);
          const live = mounted.current && uploadsRef.current.some((upload) => upload.key === entry.upload.key);
          if (live) setAttached([...attachedRef.current, added]);
          else void current.discardFile(added.id).catch(() => undefined);
        } catch (error) {
          failed(error);
        } finally {
          setUploads(uploadsRef.current.filter((upload) => upload.key !== entry.upload.key));
        }
      }
    },
    [failed, setAttached, setUploads, t],
  );

  const choosePhotos = useCallback(() => {
    if (picking) return;
    setPicking(true);
    void (async () => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        quality: 1,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        selectionLimit: Math.max(1, EMAIL_LIMITS.sendFiles - attachedRef.current.length - uploadsRef.current.length),
      });
      if (result.canceled) return;
      const picked: PickedFile[] = [];
      for (const asset of result.assets) {
        if (!mounted.current) return;
        const name = photoName(asset);
        const photo = asset.type === "video" ? { uri: asset.uri, name } : await smallerPhoto(asset.uri, name);
        picked.push({ uri: photo.uri, name: photo.name, mimeType: null });
      }
      await addPicked(picked);
    })()
      .catch(failed)
      .finally(() => {
        if (mounted.current) setPicking(false);
      });
  }, [addPicked, failed, picking]);

  const chooseFiles = useCallback(() => {
    if (picking) return;
    setPicking(true);
    void (async () => {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (result.canceled) return;
      await addPicked(
        result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? null })),
      );
    })()
      .catch(failed)
      .finally(() => {
        if (mounted.current) setPicking(false);
      });
  }, [addPicked, failed, picking]);

  const remove = useCallback(
    (file: AttachmentSummary) => {
      setAttached(attachedRef.current.filter((entry) => entry.id !== file.id));
      void hostRef.current?.discardFile(file.id).catch(() => undefined);
    },
    [setAttached],
  );

  const take = useCallback(() => {
    const files = attachedRef.current;
    setAttached([]);
    return files;
  }, [setAttached]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const left = attachedRef.current;
      attachedRef.current = [];
      for (const file of left) void hostRef.current?.discardFile(file.id).catch(() => undefined);
    };
  }, []);

  return { attached, uploads, busy: picking || uploads.length > 0, choosePhotos, chooseFiles, remove, take };
}
