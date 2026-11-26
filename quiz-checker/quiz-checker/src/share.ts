import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './native';

/** Hands a text file to the iOS share sheet (or downloads it in a browser). */
export async function shareFile(filename: string, content: string, mime: string) {
  const safe = filename.replace(/[^\p{L}\p{N}._ \-]+/gu, '-').slice(0, 90);
  if (!isNative) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = safe;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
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
    if (!/cancel/i.test(String((e as Error).message))) throw e;
  }
}
