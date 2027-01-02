/** @file Check the shared licence policy from a separate image directory. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';

async function checkDifferentImage()
{
  // The checker must load the shared Computer policy even when Ops runs it from an image directory.
  const gate = fileURLToPath(new URL('../src/hosted-licences.py', import.meta.url));
  const directory = await mkdtemp(join(tmpdir(), 'hosted-policy-'));
  try {
    const manifest = { digest: 'sha256:' + '1'.repeat(64) };
    const index = { manifests: [manifest] };
    const review = { imageDigest: '2'.repeat(64) };
    await writeFile(join(directory, 'index.json'), JSON.stringify(index));
    await writeFile(join(directory, 'review.json'), JSON.stringify(review));

    const args = [gate, '.', 'review.json', 'osi.json'];
    const options = { cwd: directory };
    const result = execFileSync('python3', args, options);
    const reply = result.toString();
    assert.equal(reply.trim(), 'fail');
  } finally {
    const cleanup = { recursive: true, force: true };
    await rm(directory, cleanup);
  }
}

it('loads the shared licence policy and refuses a review for another image', checkDifferentImage);
