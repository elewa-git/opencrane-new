/** @file Describe the active Server connection and the work it may ask a Computer to perform. */

import type { WebSocket } from 'ws';
import type { BridgeReport } from '../../reports/report-journal.ts';
import type { parseTurn } from '../../turns/input/turn-frame.ts';

/** Connection state shared by the bridge and the active socket. */
export interface BridgeSocketState {
  /** Current connection to Server when present. */
  socket?: WebSocket;
  /** Whether this connection has resumed report delivery. */
  resumed: boolean;
}

/** Describe only the turn operations that an authenticated connection can request. */
export interface TurnRunnerPort {
  /** Prevent new work while Server transfers control. */
  gate: { readonly closed: boolean };
  /** Return the signed stop acceptance before waiting for the final receipt. */
  stopBridge(value: Record<string, unknown>,
    accept: (value: Record<string, unknown>) => void): Promise<Record<string, unknown>>;
  /** Begin a turn after validating its input and permissions. */
  start(turn: ReturnType<typeof parseTurn>): Promise<void>;
  /** Pass reviewed Memory tools to a waiting private thread when supported. */
  loadRecall?(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Reserve an isolated thread for an admitted request. */
  prepareRoutine(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Cancel work and confirm when private output is clear. */
  interrupt(value: Record<string, unknown>, cleared?: () => void): Promise<void>;
  /** Return the requested bytes of an authorised file when supported. */
  readArtifact?(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Withdraw the active connection and its unfinished launches. */
  connectionLost(): void;
  /** Apply the acknowledgement to the matching pending report. */
  acknowledge(sequence: unknown, value?: Record<string, unknown>): void;
}

/** Read the report journal in sequence while the active turn waits for acknowledgements. */
export interface ReportDeliveryOptions
{
  /** Use the connection that authenticated and resumed this journal. */
  state: BridgeSocketState;
  /** Apply acknowledgements to the waiting turn before freeing delivery capacity. */
  runner: TurnRunnerPort;
  /** Read the current upper bound on a valid resume request. */
  reportCount: () => number;
  /** Send reports written after the requested position. */
  replayReports: (since: number, send: (report: BridgeReport) => void) => void;
}
