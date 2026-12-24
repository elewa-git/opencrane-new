/** @file Describe terminal output shared by the executor and the desktop. */

/** Maximum number of recent commands kept in the terminal history. */
export const terminalCommandLimit = 12;
/** Visible state of an executor command. */
export type ExecutorCommandOutput = {
  /** Thread that owns this command. */
  threadId: string;
  /** Command item to update. */
  itemId: string;
  /** Filtered text currently available to display. */
  output: string;
  /** Whether the executor has finished producing output. */
  complete?: boolean;
};
/** A group of command snapshots carried over the terminal pipe. */
export type ExecutorOutputBatch = {
  /** Latest output for each command still in the display history. */
  outputs: ExecutorCommandOutput[]
};

/** Keep the most recent characters and mark any omitted prefix. */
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
