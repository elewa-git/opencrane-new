/** @file Describe the active Server connection and the work it may ask a Computer to perform. */

import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import type { filePackets } from '../../files/files.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { approvalHolds } from '../../turns/approval-holds.ts';
import type { TurnDriver } from '../../turns/driver/turn-driver.types.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import type { parseTurn } from '../../turns/input/turn-frame.ts';

/** Connection state shared by the bridge and the active socket. */
export interface BridgeSocketState
{
  /** Current connection to Server when present. */
  socket?: WebSocket;
  /** Whether this connection has resumed report delivery. */
  resumed: boolean;
}

/** Describe only the turn operations that an authenticated connection can request. */
export interface TurnRunnerPort
{
  /** Prevent new work while Server transfers control. */
  gate: {
    /** Refuse new work after accepting a transfer of control. */
    readonly closed: boolean;
  };
  /** Return the signed stop acceptance before waiting for the final receipt. */
  stopBridge(value: JsonObject,
    accept: (value: JsonObject) => void): Promise<JsonObject>;
  /** Begin a turn after validating its input and permissions. */
  start(turn: ReturnType<typeof parseTurn>): Promise<void>;
  /** Pass reviewed Memory tools to a waiting private thread when supported. */
  loadRecall?(value: JsonObject): Promise<JsonObject>;
  /** Reserve an isolated thread for an admitted request. */
  prepareRoutine(value: JsonObject): Promise<JsonObject>;
  /** Cancel work and confirm when private output is clear. */
  interrupt(value: JsonObject, cleared?: () => void): Promise<void>;
  /** Return the requested bytes of an authorised file when supported. */
  readArtifact?(value: JsonObject): Promise<JsonObject>;
  /** Withdraw the active connection and its unfinished launches. */
  connectionLost(): void;
  /** Apply the acknowledgement to the matching pending report. */
  acknowledge(sequence: JsonValue | undefined, value?: JsonObject): void;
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

/** Connect one Computer driver to a checked report journal and optional approval queue. */
export interface BridgeSocketOptions extends ReportDeliveryOptions
{
  /** Verify client credentials and perform permitted workspace operations. */
  driver: TurnDriver;
  /** Hold tool requests only when this connection supports waiting for approval. */
  approvals?: ReturnType<typeof approvalHolds> | undefined;
}

/** Keep the authenticated turn and its report delivery tied to the same connection. */
export interface SocketConnection
{
  /** Check credentials and read the retained approval from this Computer. */
  driver: TurnDriver;
  /** Keep the current socket and whether Server has resumed report delivery. */
  state: BridgeSocketState;
  /** Route requests to the active turn while pacing report acknowledgements. */
  runner: TurnRunnerPort;
  /** Resume only from a position in this Computer's journal. */
  sendReports: (since: JsonValue | undefined) => void;
  /** Apply decisions to requests held by this Computer if supported. */
  approvals: ReturnType<typeof approvalHolds> | undefined;
}

/** Send replies and incoming file data only through the socket that received the request. */
export interface SocketRequest extends SocketConnection
{
  /** Return results to this socket even if another Server has since reconnected. */
  next: WebSocket;
  /** Assemble the file packets belonging to this connection. */
  receiveFile: ReturnType<typeof filePackets>;
  /** Check whether the approval still refers to the original waiting call. */
  retainedCall: TurnDriver['retainedCall'];
}

/** Keep the credential and its original expiry together across the WebSocket upgrade. */
export interface AcceptedCredential
{
  /** Token presented by the connecting Server. */
  value: string;
  /** Require the credential to remain valid until this Unix time in milliseconds. */
  expiresAt: number;
}

/** Read the headers from the incoming HTTP upgrade request. */
export interface UpgradeRequest
{
  /** Request carrying the short-lived credential for this connection. */
  req: IncomingMessage;
}
