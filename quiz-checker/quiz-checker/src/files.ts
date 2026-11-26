/** The few file operations the app needs, all inside its private Library folder. */
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

const directory = Directory.Library;

export async function readText(path: string): Promise<string> {
  return (await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 })).data as string;
}

export async function writeText(path: string, data: string) {
  await Filesystem.writeFile({ path, data, directory, encoding: Encoding.UTF8, recursive: true });
}

export async function readBase64(path: string): Promise<string> {
  return (await Filesystem.readFile({ path, directory })).data as string;
}

export async function writeBase64(path: string, data: string) {
  await Filesystem.writeFile({ path, data, directory, recursive: true });
}

export async function exists(path: string) {
  try {
    await Filesystem.stat({ path, directory });
    return true;
  } catch {
    return false;
  }
}

export async function remove(path: string) {
  await Filesystem.deleteFile({ path, directory }).catch(() => {});
}
