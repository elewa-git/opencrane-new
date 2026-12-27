/** @file Give the remote tool adapter the approved operation and a way to record its outcome. */
import type { ServerResponse } from 'node:http';

import type { prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { remoteEvidence } from '@opencrane/tools-dispatch/observation';

/** Identify the operation without exposing the member's account or budget to the transport. */
export interface ApprovedTool
{
  /** Match the approved tool input schema. */
  schemaDigest: string;
  /** Identify the approved operation at the destination. */
  toolName: string;
}

/** Use the destination checked by Isolation for this specific request. */
export type RemoteTarget = Awaited<ReturnType<typeof prepareRemote>>;

/** Supply the reviewed address and exact request bytes after consuming a matching permit. */
export interface RemoteExchange extends ApprovedTool
{
  /** Send only to the address that passed the network checks. */
  target: RemoteTarget;
  /** Preserve the original request that matched the digest on the permit. */
  raw: string;
  /** Use the same network settings for preparation and delivery. */
  network: RemoteNetwork;
}

/** Allow one outcome for the start saved by this dispatch. */
export type RemoteObserver = (outcome: Parameters<typeof remoteEvidence>[0],
  deadline?: number) => Promise<void>;

/** Pass only the approved exchange, current outcome recorder and time limits to the adapter. */
export interface PersonalDelivery
{
  /** Send the approved request bytes to the address that passed the network checks. */
  readonly call: RemoteExchange;
  /** Stop a pending connection if the Gateway caller disconnects. */
  readonly response: ServerResponse;
  /** Record this request's outcome before returning a reply to the caller. */
  readonly observer: RemoteObserver;
  /** Stop waiting for TLS at this local performance clock reading in milliseconds. */
  readonly deadline: number;
  /** Require a valid permit at the time of sending, in milliseconds since the Unix epoch. */
  readonly expiresAt: number;
}
