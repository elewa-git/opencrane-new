/**
 * @file Choose the tools offered with a turn and remember what was sent.
 *
 * The bridge may send the same message again when a computer is slow to accept it. The repeat must
 * carry the same tools, so the member's approval choices cannot change halfway.
 */
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import type { SessionConfiguration } from '@opencrane/events-conversations-session/types';

/** Describe one tool server and the tools the assistant may use from it during this turn. */
interface TurnToolServer {
  /** Give the short name the assistant uses for this server. */
  key: string;
  /** Identify the registered server. */
  serverId: string;
  /** Identify the approved connection that calls will use. */
  connectionId: string;
  /** Give the identity the server reported when its tools were discovered. */
  serverInfo?: {
    /** Give the name reported by the server. */
    name: string;
    /** Give the version reported by the server. */
    version: string;
  };
  /** Carry each offered tool definition as JSON text. */
  definitions: string[];
  /** Say for each tool name whether it runs at once or asks the member first. */
  modes: Record<string, 'allow' | 'ask'>;
}

/** Remember the last turn offered to a computer for one conversation. */
export interface TurnDelivery {
  /** Keep the limits of an offer that includes private memory. Such an offer is never resent. */
  recall?: {
    /** Identify the only member whose memory may be recalled. */
    requesterId: string;
    /** End the offer at this time, in milliseconds since 1970. */
    expiresAt: number;
    /** Give the size of the message before any tools were added. */
    baseMessageBytes: number;
  };
  /** Identify the message that asked for the turn. */
  turnId: string;
  /** Record when the turn was last sent, on the process's own clock. */
  sentAt: number;
  /** Keep the tools that were offered so a repeat offers the same ones. */
  tools: TurnToolServer[];
}

/** Reuse the tools already selected for a retry of the same message. */
export async function toolsForMessage(
  sentTurns: Map<string, TurnDelivery>,
  conversationId: string,
  turnId: string,
  build: () => Promise<TurnToolServer[]>,
) {
  const previous = sentTurns.get(conversationId);
  if (previous?.turnId === turnId) return previous.tools;
  const tools = await build();
  sentTurns.set(conversationId, { turnId, sentAt: performance.now(), tools });
  return tools;
}

/** Require a bound session whose configuration allows reviewed tools. */
export function mayOfferTurnTools(
  assistantKind: string,
  executionMode: SessionConfiguration['executionMode'],
  hasBinding: boolean,
): boolean
{
  const configuration = sessionConfiguration({ conversation: {}, assistantKind,
    requestedMode: executionMode, memoryEnabled: executionMode !== 'memory_free' });
  return configuration.tools === 'reviewed_mcp' && hasBinding;
}

export type { TurnToolServer };
