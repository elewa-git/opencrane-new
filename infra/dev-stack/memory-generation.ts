import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { recordIdSchema } from '@opencrane/events-fields/ids';

export async function memoryGatewayGeneration(directory: string) {
  const file = `${directory}/memory-mcp-generation`;
  try {
    const saved = await readFile(file, 'utf8');
    return recordIdSchema.parse(saved);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  // Keep an already running server and its gateway on the same instance after plain startup.
  const generation = randomUUID();
  const options = { mode: 0o600, flag: 'wx' };
  await writeFile(file, generation, options);
  return generation;
}
