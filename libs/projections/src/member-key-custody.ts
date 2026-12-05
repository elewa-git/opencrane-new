import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function checkMemberKey(directory: string, name: string, owner: number | undefined) {
  let details: ReturnType<typeof lstatSync>;
  try {
    details = lstatSync(join(directory, name));
  } catch (error) {
    // Allow writers to remove a temporary name after publishing the complete key.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT'
      && /(?:-pending|\.pending|-deleting-[a-f0-9-]+)$/u.test(name)) {
      return;
    }
    throw new Error('Member key check failed', { cause: error });
  }
  if (!details.isFile()) {
    throw new Error('Key custody requires regular key files');
  }
  if (details.uid !== owner || (details.mode & 0o7777) !== 0o600) {
    throw new Error('Key custody must use a private directory and owner-only files');
  }
}

export function checkMemberKeyFiles(directory: string, owner = process.getuid?.()) {
  const names = readdirSync(directory);
  for (const name of names) {
    checkMemberKey(directory, name, owner);
  }
}
