/** @file Send a member's assistant and budget as they change. */
import { isDeepStrictEqual } from 'node:util';
import { memberBudgetSummary } from '@opencrane/models/member-budget';
import { readBudget } from '@opencrane/budgets-pages';
import type { ChatContext } from '@opencrane/protocol/chat';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import type { WebSocket } from 'ws';
import type { FastifyBaseLogger } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth/session';
import { validChatSession } from '@opencrane/conversations/session-auth';
import { activeChatMember, isChatRefused } from '@opencrane/conversations/access';
import type { ChatOptions } from '../options.ts';
import { personalContext } from '@opencrane/conversations/context';
import { withPersonalSetup } from '../commands/personal-chat-setup.ts';

/** Share the chat context subscription with Account for private spending updates. */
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
  /** End the polling when the member disconnects. */
  function stop(): void {
    clearInterval(timer);
  }
  socket.once('close', stop);

  /** Close a connection that cannot be brought up to date in time. */
  function expire(): void {
    socket.close(1013, 'chat context unavailable');
  }
  /** Send changed context only after rechecking membership and skip overlapping polls. */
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
      // Only check setup on a new assignment. The ordinary poll and Account's
      // budget feed never need to read welcome progress or model grants.
      if (needsSetup(budgetRequested, previousAssistant, context.assistantId)) {
        frame.data = await withPersonalSetup(options, context, logger);
      }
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
      contextFailure(socket, logger, error);
    } finally {
      clearTimeout(watchdog);
      running = false;
    }
  }
  /** Start one update without holding up the timer. */
  function poll(): void {
    void update();
  }
  /** Start a single subscription and refuse a second one on the socket. */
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

/** Check chat readiness for a new assistant without repeating it on spending updates. */
function needsSetup(budget: boolean, previous: string | null | undefined, current: string | null) {
  return !budget && current && previous !== current;
}

/** Tell clients which closures are temporary and which reflect lost access. */
function contextFailure(socket: WebSocket, logger: FastifyBaseLogger, error: unknown) {
  if (isChatRefused(error)) {
    socket.close(1008, 'subscription refused');
    return;
  }
  const failure = { err: error, operation: 'chat.context' };
  logger.error(failure, 'chat context unavailable');
  socket.close(1013, 'chat context unavailable');
}

/** Include the member’s budget only when the subscriber asks for spending updates. */
async function currentContextFrame(options: ChatOptions, memberId: string, includeBudget: boolean) {
  const context: ChatContext = await personalContext(options, memberId);
  let budget: MemberBudget | undefined;
  if (includeBudget) {
    const state = await readBudget(options.db, options.silo);
    budget = memberBudgetSummary(state, memberId, context.assistantId, new Date());
  }
  return { type: 'context' as const, topic: 'chat-context' as const, data: context, budget };
}
