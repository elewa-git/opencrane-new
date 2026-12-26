/** @file Describe terminal output shared by the executor and the desktop. */

/** Maximum number of recent commands kept in the terminal history. */
export const terminalCommandLimit = 12;
/** Keep the last visible characters of one command, including whole Unicode pairs. */
const terminalCharacterLimit = 16_384;

/** Keep the most recent characters and mark any omitted prefix. */
export function outputTail(output: string): string
{
  if (output.length <= terminalCharacterLimit) {
    return output;
  }
  const characters = Array.from(output);
  if (characters.length <= terminalCharacterLimit) {
    return output;
  }
  const tail = characters.slice(-terminalCharacterLimit);
  return `[Earlier output omitted]\n${tail.join('')}`;
}
