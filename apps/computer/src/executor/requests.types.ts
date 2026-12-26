/** @file Describe the executor messages used by a Computer to run a workspace operation. */

/** Local socket methods shared by the launcher and the request checks. */
export const ExecutorMethod = {
  /** Identify the client when opening a connection. */
  Initialise: 'initialize',
  /** Confirm that the client is ready to send operations. */
  Ready: 'initialized',
  /** Start a process under the workspace user. */
  Start: 'process/start',
  /** Pass one block to the process's standard input. */
  Write: 'process/write',
  /** Ask for output after the last sequence received. */
  Read: 'process/read',
} as const;

/** The executor accepts workspace operations only in this directory. */
export const workspaceUrl = 'file:///workspace';

/** Match each reply-bearing workspace request to its allowed parameters. */
export interface WorkspaceRequests
{
  /** Introduce the Computer file client. */
  [ExecutorMethod.Initialise]: {
    /** Name used by the executor to identify this connection. */
    clientName: string;
  };
  /** Start the workspace helper without a terminal or injected environment. */
  [ExecutorMethod.Start]: {
    /** Identify the process on this connection. */
    processId: string;
    /** Executable path and arguments, in order. */
    argv: string[];
    /** Work inside the workspace exposed by the executor. */
    cwd: typeof workspaceUrl;
    /** Supply no environment overrides. */
    env: Record<string, never>;
    /** Keep the tool off the interactive terminal. */
    tty: false;
    /** Supply checked bytes through a pipe. */
    pipeStdin: true;
    /** Preserve the executable name. */
    arg0: null;
  };
  /** Send a block tagged with its position in the input. */
  [ExecutorMethod.Write]: {
    /** Identify the process consuming this input. */
    processId: string;
    /** Original byte offset, expressed in decimal. */
    writeId: string;
    /** Bytes encoded as base64. */
    chunk: string;
  };
  /** Read the next bounded group of output records. */
  [ExecutorMethod.Read]: {
    /** Identify the process producing this output. */
    processId: string;
    /** Last consumed record, or null on the first read. */
    afterSeq: number | null;
    /** Maximum bytes the executor should return. */
    maxBytes: number;
    /** Stop waiting for fresh data after this many milliseconds. */
    waitMs: number;
  };
}
