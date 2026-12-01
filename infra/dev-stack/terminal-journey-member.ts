import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page, Response, WebSocket } from 'playwright';
import { chatContextSchema } from '@opencrane/protocol';
import { connectEventStore } from '@opencrane/event-store';
import { decodeSession, loadAuthConfig } from '@opencrane/auth';
import { envelope } from '@opencrane/models';
import { getEventDefinition, memberInvitedDataSchema } from '@opencrane/events';
import { z } from 'zod';
import { authEnv, readEnv } from './config.ts';
import { localOrigin } from './identity.ts';
import { readJourneyApi, postJourneyCommand } from './browser-api.ts';
import { testUsers } from './browser-signin.ts';
import { desktopViewer } from './desktop-journey-ui.ts';

async function terminalChatIdentity(page: Page) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const response = await readJourneyApi(page, `${localOrigin}/api/chat`);
    if (response.status() === 200) {
      const identity = chatContextSchema.parse(await response.json());
      if (identity.assistantId) {
        return { ...identity, assistantId: identity.assistantId };
      }
    } else {
      assert.equal(response.status(), 425, 'Only unfinished membership projections may be pending');
    }
    await delay(100);
  }
  throw new Error('The joined member did not receive their personal chat');
}

export async function admitTerminalMember(owner: Page, member: Page): Promise<void> {
  const users = await testUsers();
  const actor = await terminalChatIdentity(owner);
  const settings = await readEnv('settings');
  const silo = settings['SILO_ID'];
  assert(silo);
  const memberId = 'terminal-journey-member';
  const invitationId = randomUUID();
  const invitation = getEventDefinition('member.invited');
  assert(invitation);
  const authSettings = await authEnv();
  const config = loadAuthConfig(authSettings);
  const context = member.context();
  const cookies = await context.cookies(localOrigin);
  function isSessionCookie(cookie: { name: string }): boolean {
    return cookie.name === config.cookieName;
  }
  const cookie = cookies.find(isSessionCookie);
  assert(cookie);
  const session = decodeSession(config, cookie.value);
  assert.equal(session.sub, users.member.id);
  assert(session.email);
  const example = memberInvitedDataSchema.parse(invitation.example);
  const data = { ...example, memberId, invitationId,
    role: 'member', email: session.email, invitedBy: actor.memberId, personalAssistant: 'provision',
    invitedIdentity: { issuer: config.issuerUrl,
      sub: users.member.id },
    expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  const event = envelope(silo, `member-${memberId}`, 'member.invited', data);
  const commandSettings = await readEnv('command');
  const events = await connectEventStore(commandSettings);
  try {
    const append = { event, expectedSequence: 0 };
    const saved = await events.store.append(append);
    assert.equal(saved.status, 'appended');
  } finally {
    await events.close();
  }
  const join = { memberId, invitationId, commandId: randomUUID(),
    displayName: 'Terminal journey member' };
  const joined = await postJourneyCommand(member, localOrigin, '/members/join', join);
  assert.equal(joined.status(), 200, 'The signed-in person joins this silo through its join command');
  const identity = await terminalChatIdentity(member);
  assert.equal(identity.memberId, memberId);
  assert.equal(identity.role, 'member');
  await member.goto(`${localOrigin}/welcome/survey`);
  const skipOptions = { name: 'Skip welcome setup', exact: true };
  const skip = member.getByRole('button', skipOptions);
  await skip.click();
  const composerOptions = { name: 'Message your agent' };
  const composer = member.getByRole('textbox', composerOptions);
  await composer.waitFor();
  assert.notEqual(identity.assistantId, actor.assistantId);
}

export async function createTerminalMemberChat(page: Page): Promise<string> {
  const identity = await terminalChatIdentity(page);
  const conversationId = randomUUID();
  const data = { id: randomUUID(), conversationId, assistantId: identity.assistantId };
  const response = await postJourneyCommand(page, localOrigin, '/api/conversations', data);
  assert.equal(response.status(), 200);
  function ownChatLoaded(response: Response): boolean {
    const address = new URL(response.url());
    const path = address.pathname;
    return path === `/api/conversations/${conversationId}/messages` && response.status() === 200;
  }
  const readable = page.waitForResponse(ownChatLoaded);
  await page.goto(`${localOrigin}/workspace?conversation=${conversationId}`);
  await readable;
  return conversationId;
}

export async function refuseOtherTerminal(page: Page, ownChat: string, otherChat: string) {
  const own = await readJourneyApi(page, `${localOrigin}/api/conversations/${ownChat}/messages`);
  assert.equal(own.status(), 200, 'The admitted member can read their own chat');
  const other = await readJourneyApi(page, `${localOrigin}/api/conversations/${otherChat}/messages`);
  assert.equal(other.status(), 403, 'The member cannot read the chat using the other computer');
  let desktopSockets = 0;
  function countSocket(socket: WebSocket): void {
    const address = new URL(socket.url());
    if (address.pathname === `/ws/conversations/${otherChat}/view`) {
      desktopSockets++;
    }
  }
  page.on('websocket', countSocket);
  try {
    await page.goto(`${localOrigin}/workspace?conversation=${otherChat}`);
    const unavailableOptions = { name: "This conversation isn't available" };
    const unavailable = page.getByRole('heading', unavailableOptions);
    await unavailable.waitFor();
    const watchOptions = { name: 'Watch your computer', exact: true };
    const watch = page.getByRole('button', watchOptions);
    assert.equal(await watch.count(), 0);
    const headers = { origin: localOrigin, 'x-opencrane-view': '1' };
    const request = { headers };
    const view = await page.request.post(
      `${localOrigin}/api/conversations/${otherChat}/view`, request);
    assert.equal(view.status(), 403, 'Chat authorisation refuses the computer view');
    const refusalSchema = z.object({ status: z.literal('refused'), attemptId: z.string() }).strict();
    refusalSchema.parse(await view.json());
    const viewer = desktopViewer(page);
    const canvas = viewer.locator('canvas');
    assert.equal(await canvas.count(), 0);
    assert.equal(desktopSockets, 0, 'The member receives no connection to the other computer');
    return { ownChatStatus: own.status(), otherChatStatus: other.status(),
      viewStatus: view.status(), desktopSockets, result: 'PASS' };
  } finally {
    page.off('websocket', countSocket);
  }
}
