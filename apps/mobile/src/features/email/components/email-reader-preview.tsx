import { Canvas, Image, type SkImage, Skia } from "@shopify/react-native-skia";
import { useEffect, useRef, useState } from "react";
import { AppState, findNodeHandle, useWindowDimensions, type ViewInstance } from "react-native";
import { isIOS } from "@/shared/lib/platform";

const READER_PAINT_MS = 160;
const PREVIEW_CAPTURE_MS = 280;
const MAX_PREVIEW_PIXELS = 3_000_000;
const MAX_CACHE_PIXELS = 6_000_000;

interface Preview {
  image: SkImage;
  windowWidth: number;
  width: number;
  height: number;
}

const previews = new Map<symbol, Preview>();

export function useEmailPreviewLifetime() {
  useEffect(() => {
    if (!isIOS) return;
    const subscription = AppState.addEventListener("memoryWarning", () => previews.clear());
    return () => {
      subscription.remove();
      previews.clear();
    };
  }, []);
}

function keepPreview(key: symbol, next: Preview) {
  previews.delete(key);
  previews.set(key, next);
  let pixels = 0;
  for (const [id, preview] of Array.from(previews).reverse()) {
    pixels += preview.image.width() * preview.image.height();
    if (pixels > MAX_CACHE_PIXELS) previews.delete(id);
  }
}

export function useEmailReaderPreview(
  key: symbol,
  height: number | undefined,
  enabled: boolean,
  onPreview?: () => void,
) {
  const view = useRef<ViewInstance>(null);
  const { width: windowWidth, scale } = useWindowDimensions();
  const [initial, setInitial] = useState(() => (enabled ? previews.get(key) : undefined));
  const preview = initial?.windowWidth === windowWidth && previews.get(key) === initial ? initial : undefined;
  useEffect(() => {
    if (!isIOS || !enabled || !height) return;
    if (preview) {
      const timer = setTimeout(() => setInitial(undefined), READER_PAINT_MS);
      return () => clearTimeout(timer);
    }
    if (previews.get(key)?.windowWidth === windowWidth) return;
    let active = true;
    const timer = setTimeout(() => {
      view.current?.measure((_x, _y, width, measuredHeight) => {
        if (!active || !view.current) return;
        if (!width || Math.abs(measuredHeight - height) > 1 || width * height * scale ** 2 > MAX_PREVIEW_PIXELS)
          return onPreview?.();
        const tag = findNodeHandle(view.current);
        if (!tag) return onPreview?.();
        void Skia.Image.MakeImageFromViewTag(tag)
          .then((image) => {
            if (!image) return;
            if (!active) return image.dispose();
            keepPreview(key, { image, windowWidth, width, height });
          })
          .catch(() => undefined)
          .finally(() => {
            if (active) onPreview?.();
          });
      });
    }, PREVIEW_CAPTURE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enabled, height, key, windowWidth, scale, preview, onPreview]);

  return { view, preview: enabled ? preview : undefined };
}

export function EmailReaderPreview({ image, width, height }: Preview) {
  return (
    <Canvas
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, width, height }}
    >
      <Image image={image} x={0} y={0} width={width} height={height} fit="fill" />
    </Canvas>
  );
}
