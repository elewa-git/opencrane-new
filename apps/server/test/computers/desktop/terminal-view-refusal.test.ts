import { expect, it, vi } from 'vitest';
import { conversations } from '@opencrane/projections-conversations-feed';
import { viewFixture } from '../../support/viewing/view-fixture.ts';
import { viewHeaders } from '../../support/viewing/view-requests.ts';

async function refusesMemberWithOnlyTheirOwnChat() {
  const open = vi.fn();
  const fixture = await viewFixture(open);
  try {
    const assistant = { assistantId: 'bob-assistant', ownerId: 'bob', kind: 'personal' };
    await fixture.append('assistant-bob-assistant', 'assistant.created', assistant, true);
    const conversation = { conversationId: 'bob-chat', assistantId: 'bob-assistant',
      createdBy: 'bob', mode: 'agent_session' };
    await fixture.append('conversation-bob-chat', 'conversation.created', conversation, true);
    await fixture.runner.run(conversations);
    const headers = viewHeaders(fixture.config, 'bob');
    const ownRequest = { url: '/api/conversations/bob-chat/messages', headers };
    const ownChat = await fixture.app.inject(ownRequest);
    expect(ownChat.statusCode).toBe(200);
    const otherRequest = { url: '/api/conversations/chat/messages', headers };
    const otherChat = await fixture.app.inject(otherRequest);
    expect(otherChat.statusCode).toBe(403);
    const viewRequest = { method: 'POST' as const, url: '/api/conversations/chat/view', headers };
    const view = await fixture.app.inject(viewRequest);
    expect(view.statusCode).toBe(403);
    expect(view.json()).not.toHaveProperty('ticket');
    expect(open).not.toHaveBeenCalled();
  } finally {
    await fixture.close();
  }
}
it('refuses another computer to an admitted member who can read only their own chat',
  refusesMemberWithOnlyTheirOwnChat);
