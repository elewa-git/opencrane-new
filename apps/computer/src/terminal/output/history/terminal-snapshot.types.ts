/** @file Describe the filtered history and activity status sent to the read-only terminal. */

/** Text and status that the viewer may see for one command. */
export type TerminalCommand = {
  /** Match a later update to this command. */
  id: string;
  /** Safe command description after masking. */
  command: string;
  /** Recent filtered output. */
  output: string;
  /** Whether the command is running or how it ended. */
  result: string;
};
/** The command list and activity state displayed together. */
export type TerminalSnapshot = {
  /** Most recent commands with their filtered output and results. */
  commands: TerminalCommand[];
  /** Whether the terminal is waiting for more work. */
  idle: boolean
};

/** Select the trusted source of visible command output. */
export const TerminalOutputSource = {
  /** Use command events sent directly by Codex. */
  Native: 'native',
  /** Only show snapshots filtered by the supervisor. */
  Executor: 'executor',
} as const;

/** Choose one source for a Computer's entire display session. */
export type TerminalOutputSource = typeof TerminalOutputSource[keyof typeof TerminalOutputSource];
