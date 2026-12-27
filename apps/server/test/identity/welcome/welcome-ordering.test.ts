import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { appendEvent } from '@opencrane/nats-broker-fixture';
import { sessionCookie } from '@opencrane/auth-fixture';
import { memberAuthorisation } from '@opencrane/authz/members';
import { conversations } from '@opencrane/projections-conversations-feed';
import { expect, it, vi } from 'vitest';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { z } from 'zod';
import { buildServer } from '../../../src/server.ts';
import { chatContextFixture } from '../../support/conversations/chat-context-fixture.ts';
import { appendWelcomeExample, completeWelcome } from '../../support/onboarding/completed-welcome.ts';

const eventSchema = eventEnvelopeSchema(z.unknown());

function observeMessageWork(store: EventStore) {
  const append = store.append.bind(store);
  const loadMemory = vi.fn();
  const callModel = vi.fn();
  const startComputerTurn = vi.fn();
  async function appendAndDispatch(command: AppendCommand) {
    const result = await append(command);
    const event = eventSchema.parse(command.event);
    if (result.status === 'appended' && event.type === 'message.posted') {
      // Model the earliest possible worker reaction, before the route resumes after append.
      loadMemory();
      callModel();
      startComputerTurn();
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(appendAndDispatch);
  return { appendSpy, loadMemory, callModel, startComputerTurn };
}

async function refusesBeforeMessageWork() {
  const fixture = await chatContextFixture();
  const serverOptions = { chat: fixture.chat };
  const app = buildServer(fixture.config, serverOptions);
  try {
    await conversations.create(fixture.chat.db);
    await fixture.assistant('personal', 'alice');
    const creation = { silo: 'test', subject: 'conversation-welcome-ordering',
      type: 'conversation.created', data: { conversationId: 'welcome-ordering',
        mode: 'agent_session', assistantId: 'personal', createdBy: 'alice' } };
    const saved = await appendEvent(fixture.chat.store, creation);
    const auth = memberAuthorisation(fixture.chat.binding);
    await auth.handler.handle(saved.event, fixture.chat.db);
    const session = { sub: 'identity-alice', orgId: 'org-test', roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = sessionCookie(fixture.config, session);
    const headers = { cookie: cookie.cookie,
      origin: new URL(fixture.config.redirectUri).origin };
    const request = { method: 'POST' as const,
      url: '/api/conversations/welcome-ordering/messages', headers,
      payload: { id: 'welcome-ordering-message', text: 'Hello' } };
    const expectedRefusal = { status: 'refused', reason: 'welcome_required' };
    const work = observeMessageWork(fixture.chat.store);
    for (const skipped of [false, true]) {
      if (skipped) {
        await appendWelcomeExample(fixture.chat.store, 'onboarding.survey_skipped');
        work.appendSpy.mockClear();
      }
      const response = await app.inject(request);
      expect.soft(work.loadMemory).not.toHaveBeenCalled();
      expect.soft(work.callModel).not.toHaveBeenCalled();
      expect.soft(work.startComputerTurn).not.toHaveBeenCalled();
      expect.soft(work.appendSpy).not.toHaveBeenCalled();
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toEqual(expectedRefusal);
    }
    await completeWelcome(fixture.chat.store);
    const accepted = await app.inject(request);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(work.loadMemory).toHaveBeenCalledExactlyOnceWith();
    expect(work.callModel).toHaveBeenCalledExactlyOnceWith();
    expect(work.startComputerTurn).toHaveBeenCalledExactlyOnceWith();
  } finally {
    vi.restoreAllMocks();
    await app.close();
    await fixture.close();
  }
}

it('refuses unfinished and skipped welcome before Memory, model or computer work',
  refusesBeforeMessageWork);
