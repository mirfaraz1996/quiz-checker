import { Capacitor, registerPlugin } from '@capacitor/core';
import type { OcrLine } from './core/names';

interface SheetScannerPlugin {
  scan(): Promise<{ pages: string[] }>;
  recognizeText(options: { image: string; customWords?: string[] }): Promise<{ lines: OcrLine[] }>;
}

const SheetScanner = registerPlugin<SheetScannerPlugin>('SheetScanner');

/** False when running in a desktop browser during development. */
export const isNative = Capacitor.isNativePlatform();

/** Opens the document camera. Returns image URLs, or an empty list if cancelled. */
export async function scanWithCamera(): Promise<string[]> {
  const { pages } = await SheetScanner.scan();
  return pages.map((p) => Capacitor.convertFileSrc(p));
}

/** On-device text recognition. null when it is not available. */
export async function recognise(jpegBase64: string, customWords: string[] = []): Promise<OcrLine[] | null> {
  if (!isNative) return null;
  return (await SheetScanner.recognizeText({ image: jpegBase64, customWords })).lines;
}
