/** @file Specify the checks a desktop writer must supply before forwarding input. */

/** Keep control of the lease with the caller while checking each complete input message. */
export interface DesktopWriter {
  /** Confirm that this session still holds the named lease. */
  allows(leaseId: string, writerSessionId: string): boolean;
  /** Stop input before reporting a refusal to the caller. */
  close(): void;
  /** Return false when the message cannot be sent under the current lease. */
  send(
    bytes: Buffer,
    forward: (bytes: Buffer, signal: AbortSignal) => void | Promise<void>,
  ): boolean;
}
