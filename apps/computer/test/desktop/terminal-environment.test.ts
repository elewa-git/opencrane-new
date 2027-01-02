import { expect, it } from 'vitest';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';

async function keepsSupervisorSecretsOutOfBridge() {
  const environment = { SESSION_SECRET: 'dummy-supervisor-session-value',
    DATABASE_PASSWORD: 'dummy-supervisor-database-value' };
  const options = { installedSource: true, protected: true, environment };
  const computer = await uploadComputer(true, '', options);
  try {
    const script = `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const identity = readFileSync('/run/executor/supervisor/bridge-identity', 'utf8');
const pid = identity.split(' ')[0];
const bytes = readFileSync('/proc/' + pid + '/environ', 'utf8');
const entries = bytes.split('\\0');
const names = [];
for (const entry of entries) {
  if (entry) names.push(entry.split('=')[0]);
}
names.sort();
assert.deepEqual(names, ['GATEWAY', 'HOME', 'MODEL', 'PATH', 'POD_UID', 'PROXY_CALLER_TOKEN']);
console.log('PASS bridge environment allowlist');
`;
    const result = await computer.exec('node', '--input-type=module', '-e', script);
    expect(result).toContain('PASS bridge environment allowlist');
  } finally {
    await computer.close();
  }
}
it('starts the bridge with only its six allowed environment variables',
  keepsSupervisorSecretsOutOfBridge, 60_000);
