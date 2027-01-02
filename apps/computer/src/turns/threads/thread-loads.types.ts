/** @file Describe how a Computer connects an admitted turn to the right private thread. */

import type { privateCallers } from '@opencrane/computers-private-callers';
import type { CodexRpc } from '../../codex/notifications/requests.types.ts';
import type { computerSessionInstructions } from '../../codex/codex-config.ts';
import type { Turn } from '../input/turn-frame.types.ts';

/** Register one turn's offered tools before discovery or when binding the selected thread. */
export type ToolCatalogue = {
  /** Address the catalogue from the local MCP endpoint. */
  loadKey: string;
  /** Limit the catalogue to the admitted conversation. */
  conversation: string;
  /** Supply only the servers authorised for this turn. */
  tools: NonNullable<Turn['tools']>;
  /** Bind the thread once Codex reports its identity. */
  thread: string | undefined;
  /** Identify the turn that requested these tools. */
  turnId: string;
} & (PrivateGeneration | OrdinaryLoad);

/** Require the Computer and input versions together for a private load. */
type PrivateGeneration = Pick<RecallOwner, 'generation' | 'inputGeneration'>;

/** Ordinary loads carry no private call identity. */
type OrdinaryLoad = {
  generation?: never;
  inputGeneration?: never;
};

/** Operations needed to change which conversation is loaded in Codex. */
export interface ThreadLoadDriver {
  /** Select instructions for this admitted turn. */
  instructions?(turn: Turn): ReturnType<typeof computerSessionInstructions>;
  /** Call the connected Codex process. */
  rpc: CodexRpc;
  /** Associate an admitted tool catalogue with this load. */
  catalogue?(input: ToolCatalogue): Promise<void>;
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

/** Identity supplied by the trusted caller registry before a session is attached. */
export interface RecallOwner
{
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
  /** Check caller identity and permission for each private operation. */
  authority: Pick<ReturnType<typeof privateCallers>, 'identify' | 'permits' | 'check'>;
  /** Registration that binds the caller to this private thread. */
  registration: ReturnType<ReturnType<typeof privateCallers>['register']>;
}

/** Link a grant to the caller authorised to load this private catalogue. */
export interface RecallToolBinding
{
  /** Caller that the supervisor registered when the session opened. */
  caller: string;
  /** Permissions scoped to one thread, turn and pair of generations. */
  grant: PrivateGrant;
}

/** Identity, permissions and connection that must agree for a private load. */
export interface PrivateThreadBinding extends RecallOwner
{
  /** Tools admitted for this private load. */
  tools: NonNullable<Turn['tools']>;
  /** Permission issued for the private caller and thread. */
  grant: PrivateGrant;
  /** Check that the tools still belong to the approved request. */
  checkTools(tools: object, identity: RecallToolBinding): boolean;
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
