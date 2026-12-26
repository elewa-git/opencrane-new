/** @file Describe the permitted destination, private listener and record of a closed relay. */
import type { Socket } from 'node:net';

import type { z } from 'zod';

import type { egressCloseSchema } from '@opencrane/events-egress/observations';
import type { EgressTransport } from '@opencrane/isolation/network/egress-guard';

/** Reserve one private port until the registry releases the permit. */
export interface RelayListener
{
  /** Resolve with a local host and port once the gateway can connect. */
  open(): Promise<string>;
  /** Release the port even if the bind failed. */
  close(): void;
}

/** Let the application supply the local listener and tests substitute the remote connection. */
export interface RelayHost
{
  /** Pass incoming sockets to the registry for the remaining access checks. */
  createListener(accept: (socket: Socket) => void): RelayListener;
  /** Use system DNS and TCP when the caller leaves this out. */
  transport?: EgressTransport;
}

/** Keep the close record in step with the fields saved in an observation. */
export type EgressCloseRecord = z.output<typeof egressCloseSchema>;

/** Use the same destination after registration and when closing the selected connections. */
export type Destination = Pick<EgressCloseRecord, 'host' | 'port'>;

/** Keep a connection open only while the permit and its checks are current. */
export type Registration = Destination & {
  /** Refuse a second use, including after expiry. */
  permitId: string;
  /** Release the port at this wall clock time in milliseconds. */
  expiresAt: number;
  /** Count time spent proving access against the first check deadline. */
  proofStartedAt?: number;
  /** Confirm access again while the connection is open. */
  recheck?: () => Promise<void>;
  /** Check access after preparing the receipt and before binding the port. */
  confirm?: () => Promise<void>;
};

/** Use only a recorded close reason so the receipt never includes a private error. */
export type CloseReason = EgressCloseRecord['reason'];

/** Distinguish a confirmed refusal from a check that could not finish. */
export type RecheckReason = Extract<CloseReason, 'revoked' | 'unavailable'>;

/** Give the receipt writer a single account of how the connection ended. */
export type CloseRecord = (record: EgressCloseRecord) => void;

/** Return a way to cancel the prepared receipt if the final access check fails. */
export type Prepare = (request: Registration) => Promise<void | (() => void)>;
