import { sessionConfiguration } from '@opencrane/events/session-configuration';
import type { SessionConfiguration } from '@opencrane/events/session-configuration/types';

interface TurnToolServer {
  key: string;
  serverId: string;
  connectionId: string;
  serverInfo?: { name: string; version: string };
  definitions: string[];
  modes: Record<string, 'allow' | 'ask'>;
}

export interface TurnDelivery {
  recall?: { requesterId: string; expiresAt: number; baseMessageBytes: number };
  turnId: string;
  sentAt: number;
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
