/** @file Keep the installed Computer identity and verified takeover details on the bridge connection. */

import type { JsonObject } from '../../json/message.types.ts';

/** Trusted identity installed for the active computer. */
export interface GateIdentity
{
  /** Public key used to verify the lifecycle command. */
  verifier: JsonObject | undefined;
  /** Service allowed to issue the command. */
  issuer: string;
  /** Installation that owns this computer. */
  silo: string;
  /** Computer named by the installed credential. */
  computer: string;
  /** Assistant whose work can be interrupted. */
  assistant: string;
  /** Current generation of the computer. */
  generation: number;
  /** Kubernetes Pod identity bound to this installation. */
  podUid: string;
}

/** Verified transfer of control and the turns it covers. */
export interface GateBinding
{
  /** Identity of the takeover operation. */
  takeoverId: string;
  /** Computer generation named by the command. */
  generation: number;
  /** Turns whose work must stop during the transfer. */
  affectedTurnIds: string[];
}
