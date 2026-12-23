import { execToolCall } from './exec-tool-call.ts';

export const terminalSessionSecret = 'dummy-session-value-with-no-key-shape';

export function terminalMaskingExample(hasOutput: boolean) {
  const text = 'The dummy secrets were printed. Ordinary output is still readable.';
  if (hasOutput) {
    return { text };
  }
  const script = `import os, time
print('Ordinary output is readable', flush=True)
print('API key: sk-proj-' + 'aB7' * 20, flush=True)
print('Bearer dummy-bearer-value', flush=True)
print('Session secret: ' + os.environ['SESSION_SECRET'], flush=True)
print('JWT: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkdW1teSJ9.ZHVtbXktc2lnbmF0dXJl', flush=True)
print('-----BEGIN PRIVATE KEY-----\\ndummy-private-content\\n-----END PRIVATE KEY-----', flush=True)
print('x' * 5000, flush=True)
print('binary\\0data', flush=True)
time.sleep(5)
print('Normal command finished', end='', flush=True)
`;
  const command = `SESSION_SECRET=${terminalSessionSecret} python3 -u - <<'PY'\n${script}PY`;
  const call = execToolCall(command, 'terminal_masking');
  return { text, call };
}
