import { rename, writeFile } from 'node:fs/promises';

export async function publishWebRequest(path: string, text: string) {
  const temporaryPath = `${path}.tmp`;
  // Publish complete files, as the shell does, before the bridge watches them.
  await writeFile(temporaryPath, text);
  await rename(temporaryPath, path);
}
