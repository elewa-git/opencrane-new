/** @file Describe terminal output shared by the executor and the desktop. */

/** Maximum number of recent commands kept in the terminal history. */
export const terminalCommandLimit = 12;

/** Keep the most recent characters and mark any omitted prefix. */
export function outputTail(output: string): string
{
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
