import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { assert, it } from 'vitest';

import { defaultImage } from '../../../../tests/fixtures/computer/src/computer-container.ts';

const execute = promisify(execFile);

async function readsBridgeRepliesAsShellUser()
{
  const image = process.env['COMPUTER_TEST_IMAGE'] ?? defaultImage;
  const command = resolve('apps/computer/src/web/opencrane-web.py');
  const probe = resolve('apps/computer/test/support/web/web-command-users.py');
  const argumentsList = ['run', '--rm', '--network', 'none', '--user', '0:0',
    '--mount', `type=bind,source=${command},target=/app/src/web/opencrane-web.py,readonly`,
    '--mount', `type=bind,source=${probe},target=/web-command-users.py,readonly`,
    '--entrypoint', 'nice', image, '-n', '10', '/usr/bin/python3', '/web-command-users.py'];
  const result = await execute('docker', argumentsList);
  assert.strictEqual(result.stdout.trim(),
    'PASS: two pages and a plain refusal with separate bridge and shell users');
}

it('reads two pages and a refusal as UID 1001 from UID 1000 replies in a 0755 directory',
  readsBridgeRepliesAsShellUser, 30_000);
