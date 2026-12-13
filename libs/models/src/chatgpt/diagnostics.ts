import { createLogger } from '@opencrane/observability';
import { MemberAccessRefused } from '../member-authority.ts';
import { CommandAccessRefused } from '@opencrane/auth';

export const linkLogger = createLogger('chatgpt-link');
type Operation = 'membership' | 'authorization' | 'exchange' | 'persist' | 'read' | 'remove';

/** Skip expected refusals and log only the failed step because errors may contain tokens. */
export function reportFailure(operation: Operation, error: unknown) {
  if (error instanceof MemberAccessRefused || error instanceof CommandAccessRefused) return;
  linkLogger.warn({ operation, category: 'unavailable' }, 'ChatGPT link failed');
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
