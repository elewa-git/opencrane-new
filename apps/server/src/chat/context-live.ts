import { isDeepStrictEqual } from 'node:util';
import { memberBudgetSummary, readBudget } from '@opencrane/models';
import type { MemberBudget } from '@opencrane/protocol';
import type { WebSocket } from 'ws';
import type { FastifyBaseLogger } from 'fastify';
import type { AuthConfig, SessionData } from '@opencrane/auth';
import { validChatSession } from './session-auth.ts';
import { activeChatMember, isChatRefused, type ChatOptions } from './access.ts';
import { personalContext } from './context.ts';

// Reuse the member's context subscription for Account's private budget updates.
export function contextSubscription(
  socket: WebSocket, session: SessionData, config: AuthConfig,
  logger: FastifyBaseLogger, options?: ChatOptions,
) {
  let running = false;
  let memberId: string | undefined;
  let previousAssistant: string | null | undefined;
  let previousBudget: MemberBudget | undefined;
  let budgetRequested = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  function stop(): void {
    clearInterval(timer);
  }
  socket.once('close', stop);

  function expire(): void {
    socket.close(1013, 'chat context unavailable');
  }
  async function update(): Promise<void> {
    if (running || socket.readyState !== socket.OPEN) {
      return;
    }
    running = true;
    const watchdog = setTimeout(expire, 1500);
    try {
      if (!options || !validChatSession(session, config, options)) {
        socket.close(1008, 'subscription refused');
        return;
      }
      memberId ??= await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        socket.close(1008, 'subscription refused');
        return;
      }
      await activeChatMember(options, memberId);
      const frame = await currentContextFrame(options, memberId, budgetRequested);
      const { data: context, budget } = frame;
      // Check removal again after reading content. A slow read must not deliver after closure.
      await activeChatMember(options, memberId);
      if (socket.readyState !== socket.OPEN) {
        return;
      }
      if (previousAssistant === context.assistantId && isDeepStrictEqual(previousBudget, budget)) {
        return;
      }
      if (socket.bufferedAmount > 64 * 1024) {
        expire();
        return;
      }
      const encodedFrame = JSON.stringify(frame);
      socket.send(encodedFrame);
      previousAssistant = context.assistantId;
      previousBudget = budget;
    } catch (error) {
      if (isChatRefused(error)) {
        socket.close(1008, 'subscription refused');
      } else {
        const failure = { err: error, operation: 'chat.context' };
        logger.error(failure, 'chat context unavailable');
        expire();
      }
    } finally {
      clearTimeout(watchdog);
      running = false;
    }
  }
  function poll(): void {
    void update();
  }
  return function subscribe(includeBudget = false): void {
    if (timer) {
      socket.close(1008, 'subscription refused');
      return;
    }
    budgetRequested = includeBudget;
    timer = setInterval(poll, 250);
    timer.unref();
    poll();
  };
}

async function currentContextFrame(options: ChatOptions, memberId: string, includeBudget: boolean) {
  const context = await personalContext(options, memberId);
  let budget: MemberBudget | undefined;
  if (includeBudget) {
    const state = await readBudget(options.db, options.silo);
    budget = memberBudgetSummary(state, memberId, context.assistantId, new Date());
  }
  return { type: 'context' as const, topic: 'chat-context' as const, data: context, budget };
}
