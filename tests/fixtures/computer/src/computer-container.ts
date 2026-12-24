/** @file Run the selected Computer image with the capabilities and mounts used by tests. */

import { randomUUID } from 'node:crypto';

/** Give the Computer a private volume and add only the capabilities required by the silo. */
export function computerRunArguments(disk: string, environment: Record<string, string> = {}): string[] {
  const argumentsValue = ['run', '-d', '--name', `upload-computer-${randomUUID()}`,
    '-p', '127.0.0.1::8081', '--cap-drop=ALL', '--cap-add=SETUID', '--cap-add=SETGID',
    '--cap-add=CHOWN', '--cap-add=DAC_OVERRIDE', '-v', `${disk}:/home/agent`];
  for (const [name, value] of Object.entries(environment)) {
    argumentsValue.push('-e', `${name}=${value}`);
  }
  return argumentsValue;
}
