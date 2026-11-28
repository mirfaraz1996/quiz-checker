// Reading QR codes from the camera or from a photo, on the phone itself.

type Reader = (data: Uint8ClampedArray, width: number, height: number, options?: object) => { data: string } | null;

let loading: Promise<Reader> | null = null;
export const loadReader = () =>
  (loading ??= import('jsqr').then((m) => ((m as { default?: unknown }).default ?? m) as unknown as Reader));

/**
 * Looks for a code in part of a picture, shrunk to at most `size` pixels across.
 * @param square read only the middle square, which is what the viewfinder shows
 */
export function readPicture(
  read: Reader,
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  size: number,
  square = false,
): string | null {
  if (!width || !height) return null;
  const sw = square ? Math.min(width, height) : width;
  const sh = square ? sw : height;
  const scale = Math.min(1, size / Math.max(sw, sh));
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(source, (width - sw) / 2, (height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  return read(pixels.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data || null;
}

/** Reads a code from a photo, trying a few sizes because large photos often read better shrunk. */
export async function readPhoto(file: Blob): Promise<string | null> {
  const read = await loadReader();
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    for (const size of [1200, 800, 1600, 600, 2200]) {
      const found = readPicture(read, canvas, image, image.naturalWidth, image.naturalHeight, size);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 0));
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const openCamera = () => {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('no camera'));
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
};
