/** @file Describe how a Computer connects an admitted turn to the right private thread. */

import type { privateCallers } from '@opencrane/models/private-callers';
import type { computerSessionInstructions } from '../../codex/codex-config.ts';
import type { Turn } from '../input/turn-frame.types.ts';

/** Operations needed to change which conversation is loaded in Codex. */
export interface ThreadLoadDriver {
  /** Select instructions for this admitted turn. */
  instructions?(turn: Turn): ReturnType<typeof computerSessionInstructions>;
  /** Call the connected Codex process. */
  rpc(method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Associate an admitted tool catalogue with this load. */
  catalogue?(loadKey: string, conversation: string, tools: NonNullable<Turn['tools']>,
    thread: string | undefined, turnId: string,
    generations?: { generation: number; inputGeneration: number }): Promise<void>;
  /** Release a previous catalogue after a load ends. */
  dropCatalogue?(loadKey: string): Promise<void>;
  /** Wait for discovery of the admitted tools. */
  discovered?(loadKey: string): Promise<void>;
}

type PrivateGrant = Parameters<ReturnType<typeof privateCallers>['register']>[0] & {
  silo: string;
  requesterId: string;
  assistantId: string;
  computerId: string;
  thread: string;
};

// Supply this binding only from the trusted caller registry and reviewed server assembly.
/** Identity, permissions and connection that must agree for a private load. */
export interface PrivateThreadBinding {
  /** Turn that requested the private session. */
  turnId: string;
  /** Conversation allowed to use this thread. */
  conversation: string;
  /** Active computer generation. */
  generation: number;
  /** Version of the admitted turn input. */
  inputGeneration: number;
  /** Private caller registered for the session. */
  caller: string;
  /** Tools admitted for this private load. */
  tools: NonNullable<Turn['tools']>;
  /** Permission issued for the private caller and thread. */
  grant: PrivateGrant;
  /** Check that the tools still belong to the approved request. */
  checkTools(tools: object, identity: { caller: string; grant: PrivateGrant }): boolean;
  /** Check caller identity and permission for each private operation. */
  authority: Pick<ReturnType<typeof privateCallers>, 'identify' | 'permits' | 'check'>;
  /** Registration that binds the caller to this private thread. */
  registration: ReturnType<ReturnType<typeof privateCallers>['register']>;
  /** Connection dedicated to the private load. */
  session: Pick<ThreadLoadDriver, 'rpc'> & {
    /** Stop the private connection after a failed or withdrawn load. */
    close(): void;
    /** Signal when the private connection has closed. */
    closed: Promise<void>;
    /** Permit the expected Memory server to request consent. */
    allowMemoryConsent?(serverKey: string): void
  };
}
