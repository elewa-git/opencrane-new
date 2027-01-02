/** @file Log personal plan failures without exposing tokens or account details. */
import { createLogger } from '@opencrane/observability';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { CommandAccessRefused } from '@opencrane/auth-tokens/command-capability';

/** Keep all personal plan messages under one name in the service log. */
export const linkLogger = createLogger('chatgpt-link');
type Operation = 'membership' | 'authorization' | 'exchange' | 'persist' | 'read' | 'remove' |
  'renew' | 'reply' | 'usage';
type Category = 'unavailable' | 'revoked';

/**
 * Skip expected refusals and log only the failed step and its category, because errors may
 * contain tokens. `revoked` marks a grant OpenAI refused; `unavailable` is temporary.
 */
export function reportFailure(operation: Operation, error: unknown,
  category: Category = 'unavailable') {
  if (error instanceof MemberAccessRefused || error instanceof CommandAccessRefused) return;
  linkLogger.warn({ operation, category }, 'ChatGPT link failed');
}

/** Block a grant change if the latest membership check fails or cannot complete. */
export async function requireFresh(fresh: () => Promise<void>) {
  try {
    await fresh();
  } catch (error) {
    reportFailure('membership', error);
    throw new MemberAccessRefused('ChatGPT access unavailable', { cause: error });
  }
}
