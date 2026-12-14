import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './native';

const cancelled = (e: unknown) => /cancel/i.test(String((e as Error)?.message));

/** Hands a text file to the iOS share sheet (or downloads it in a browser). */
export async function shareFile(filename: string, content: string, mime: string): Promise<string> {
  const safe = filename.replace(/[^\p{L}\p{N}._ \-]+/gu, '-').slice(0, 90);
  if (!isNative) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = safe;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return `Downloaded ${safe}`;
  }
  const { uri } = await Filesystem.writeFile({
    path: safe,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  try {
    await Share.share({ files: [uri] });
  } catch (e) {
    // Closing the share sheet is not an error.
    if (!cancelled(e)) throw e;
  }
  return '';
}

/** Hands a binary file (such as a PDF) to the iOS share sheet, or downloads it in a browser. */
export async function shareBytes(filename: string, bytes: Uint8Array, mime: string): Promise<string> {
  const safe = filename.replace(/[^\p{L}\p{N}._ \-]+/gu, '-').slice(0, 90);
  if (!isNative) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    a.download = safe;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return `Downloaded ${safe}`;
  }
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const { uri } = await Filesystem.writeFile({ path: safe, data: btoa(text), directory: Directory.Cache });
  try {
    await Share.share({ files: [uri] });
  } catch (e) {
    if (!cancelled(e)) throw e;
  }
  return '';
}

export async function shareText(text: string): Promise<string> {
  if (!isNative) {
    await navigator.clipboard.writeText(text);
    return 'Copied to the clipboard';
  }
  try {
    await Share.share({ text });
  } catch (e) {
    if (!cancelled(e)) throw e;
  }
  return '';
}
