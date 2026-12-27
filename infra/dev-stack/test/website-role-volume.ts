/** @file Recreate one role's Kubernetes Secret for local installer and service tests. */
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { WebsiteIdentity } from '@opencrane/computers-website-permissions/transport.types';

/** Model one immutable Kubernetes Secret. Only this role's private key belongs in its directory. */
export async function websiteRoleVolume(identity: WebsiteIdentity)
{
  const base = await realpath(tmpdir());
  const root = await mkdtemp(join(base, 'website-role-'));
  const generation = '..2026_10_01_00_00_00.123456789';
  const revision = join(root, generation);
  const active = '..data';
  const files = {
    'ca.crt': identity.local.ca,
    'tls.crt': identity.local.cert,
    'tls.key': identity.local.key,
    'peer.crt': identity.peer,
  };

  /** Erase the whole role, including the private key, even if preparation fails. */
  async function close()
  {
    const options = { force: true, recursive: true };
    await rm(root, options);
  }

  try
  {
    await mkdir(revision);
    for (const [name, bytes] of Object.entries(files))
    {
      const file = join(revision, name);
      const permissions = { mode: 0o440 };
      await writeFile(file, bytes, permissions);
      await chmod(file, permissions.mode);
      await symlink(join(active, name), join(root, name));
    }
    await symlink(generation, join(root, active));
    return { root, revision, close };
  }
  catch (error)
  {
    await close();
    throw error;
  }
}
