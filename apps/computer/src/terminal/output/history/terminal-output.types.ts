/** @file Describe the command output and completion flags delivered to the terminal. */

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
