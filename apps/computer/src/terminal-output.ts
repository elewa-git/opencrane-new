export const terminalCommandLimit = 12;
export type ExecutorCommandOutput = {
  threadId: string;
  itemId: string;
  output: string;
  complete?: boolean;
};
export type ExecutorOutputBatch = { outputs: ExecutorCommandOutput[] };

export function outputTail(output: string): string {
  if (output.length <= 16_384) {
    return output;
  }
  const characters = Array.from(output);
  if (characters.length <= 16_384) {
    return output;
  }
  const tail = characters.slice(-16_384);
  return `[Earlier output omitted]\n${tail.join('')}`;
}
