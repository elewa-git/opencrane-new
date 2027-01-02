/** @file Send a member's assistant and budget as they change. */
import { isDeepStrictEqual } from 'node:util';
import type { FastifyBaseLogger } from 'fastify';
import type { WebSocket } from 'ws';
import type { AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { readBudget } from '@opencrane/budgets-pages';
import { memberBudgetSummary } from '@opencrane/budgets-pages/member';
import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { personalContext } from '@opencrane/conversations-sessions-context';
import { validChatSession } from '@opencrane/conversations-sessions-access/authentication';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import { ContextMessage } from '@opencrane/protocol-connection-socket/context';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import { maximumQueuedBytes, SocketClose } from '../../realtime/socket-limits.ts';
import { withPersonalSetup } from '../commands/personal-chat-setup.ts';
import type { ChatOptions } from '../options.ts';

/** Poll an active subscription four times per second. */
const updateIntervalMs = 250;
/** End an update that has not established access and sent its result in time. */
const updateTimeoutMs = 1_500;
/** Tell the browser it can retry without exposing the failed read. */
const contextUnavailable = 'chat context unavailable';

/** Identify the failed context lookup without including personal details. */
const contextLogName = 'chat.context';

/** Share the chat context subscription with Account for private spending updates. */
export function contextSubscription(
  socket: WebSocket, session: SessionData, config: AuthConfig,
  logger: FastifyBaseLogger, options?: ChatOptions,
)
{
  let running = false;
  let memberId: string | undefined;
  let previousAssistant: string | null | undefined;
  let previousBudget: MemberBudget | undefined;

  /** Send changed context only after rechecking membership and skip overlapping polls. */
  async function update(budgetRequested: boolean): Promise<void>
  {
    if (running || socket.readyState !== socket.OPEN)
    {
      return;
    }
    running = true;
    const watchdog = setTimeout(expireContext, updateTimeoutMs, socket);
    try
    {
      if (!options || !validChatSession(session, config, options))
      {
        refuseSubscription(socket);
        return;
      }
      memberId ??= await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        refuseSubscription(socket);
        return;
      }
      await activeChatMember(options, memberId);
      const frame = await currentContextFrame(options, memberId, budgetRequested);
      const { data: context, budget } = frame;
      // Only check setup on a new assignment. The ordinary poll and Account's
      // budget feed never need to read welcome progress or model grants.
      if (needsSetup(budgetRequested, previousAssistant, context.assistantId))
      {
        frame.data = await withPersonalSetup(options, context, logger);
      }
      // Check removal again after reading content. A slow read must not deliver after closure.
      await activeChatMember(options, memberId);
      if (socket.readyState !== socket.OPEN)
      {
        return;
      }
      if (previousAssistant === context.assistantId && isDeepStrictEqual(previousBudget, budget))
      {
        return;
      }
      if (socket.bufferedAmount > maximumQueuedBytes)
      {
        expireContext(socket);
        return;
      }
      const encodedFrame = JSON.stringify(frame);
      socket.send(encodedFrame);
      previousAssistant = context.assistantId;
      previousBudget = budget;
    }
    catch (error)
    {
      if (error instanceof Error && isChatRefused(error))
      {
        refuseSubscription(socket);
        return;
      }
      const err = serviceLogCause.parse(error);
      const failure = { err, operation: contextLogName };
      logger.error(failure, contextUnavailable);
      expireContext(socket);
    }
    finally
    {
      clearTimeout(watchdog);
      running = false;
    }
  }

  return scheduleContextUpdates(socket, update);
}

/** Start polling on the first subscription and stop it when the connection closes. */
function scheduleContextUpdates(socket: WebSocket, update: (includeBudget: boolean) => Promise<void>)
{
  let budgetRequested = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  /** End the polling when the member disconnects. */
  function stop(): void
  {
    clearInterval(timer);
  }
  socket.once('close', stop);

  /** Start one update without holding up the timer. */
  function poll(): void
  {
    void update(budgetRequested);
  }

  /** Start a single subscription and refuse a second one on the socket. */
  return function subscribe(includeBudget = false): void
  {
    if (timer)
    {
      refuseSubscription(socket);
      return;
    }
    budgetRequested = includeBudget;
    timer = setInterval(poll, updateIntervalMs);
    timer.unref();
    poll();
  };
}

/** Close a connection that cannot be brought up to date in time. */
function expireContext(socket: WebSocket): void
{
  socket.close(SocketClose.RetryLater, contextUnavailable);
}

/** Distinguish missing access from a temporary error on the same socket. */
function refuseSubscription(socket: WebSocket): void
{
  socket.close(SocketClose.Refused, 'subscription refused');
}

/** Check chat readiness for a new assistant without repeating it on spending updates. */
function needsSetup(budget: boolean, previous: string | null | undefined, current: string | null)
{
  return !budget && current && previous !== current;
}

/** Include the member’s budget only when the subscriber asks for spending updates. */
async function currentContextFrame(options: ChatOptions, memberId: string, includeBudget: boolean)
{
  const context: ChatContext = await personalContext(options, memberId);
  let budget: MemberBudget | undefined;
  if (includeBudget)
  {
    const state = await readBudget(options.db, options.silo);
    budget = memberBudgetSummary(state, memberId, context.assistantId, new Date());
  }
  return {
    type: ContextMessage.Update,
    topic: ContextMessage.Topic,
    data: context,
    budget,
  } satisfies ServerMessage;
}
