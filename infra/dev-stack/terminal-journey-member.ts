import { completePersonalWelcome } from './browser-persona.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page, WebSocket } from 'playwright';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import { decodeSession } from '@opencrane/auth-sessions';
import { loadAuthConfig } from '@opencrane/auth/config';
import { z } from 'zod';
import { authEnv } from './config.ts';
import { localOrigin } from './identity.ts';
import { readJourneyApi, postJourneyCommand } from './browser-api.ts';
import { testUsers } from './browser-signin.ts';
import { desktopViewer } from './desktop-journey-ui.ts';
import { sendUploadedMessage } from './browser-upload-message.ts';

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

/**
 * Join the signed-in member through an invitation and confirm they have their own assistant
 * before testing terminal access.
 */
export async function admitTerminalMember(owner: Page, member: Page): Promise<void> {
  const users = await testUsers();
  const actor = await terminalChatIdentity(owner);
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
  const memberId = randomUUID();
  const invitation = { memberId, commandId: randomUUID(), email: session.email,
    expectedSequence: 0, role: 'member', personalAssistant: 'provision' };
  const invited = await postJourneyCommand(owner, localOrigin, '/api/invitations', invitation);
  assert.equal(invited.status(), 200, 'The owner invites the signed-in person as an ordinary member');
  const receiptSchema = z.object({ status: z.literal('appended'), memberId: z.string(),
    invitationId: z.string() });
  const receipt = receiptSchema.parse(await invited.json());
  assert.equal(receipt.memberId, memberId);
  await member.goto(`${localOrigin}/join/${memberId}/${receipt.invitationId}`);
  const nameOptions = { name: 'Display name', exact: true };
  const name = member.getByRole('textbox', nameOptions);
  await name.fill('Terminal journey member');
  const acceptOptions = { name: 'Accept invitation', exact: true };
  const accept = member.getByRole('button', acceptOptions);
  await accept.click();
  const skipOptions = { name: 'Skip welcome setup', exact: true };
  const skip = member.getByRole('button', skipOptions);
  await skip.waitFor();
  await completePersonalWelcome(member, localOrigin);
  await member.goto(`${localOrigin}/workspace`);
  const composerOptions = { name: 'Message your agent' };
  const composer = member.getByRole('textbox', composerOptions);
  await composer.waitFor();
  const identity = await terminalChatIdentity(member);
  assert.equal(identity.memberId, memberId);
  assert.equal(identity.role, 'member');
  assert.notEqual(identity.assistantId, actor.assistantId);
}

export async function createTerminalMemberChat(page: Page): Promise<string> {
  await page.goto(`${localOrigin}/workspace`);
  const exact = { exact: true };
  const sessionsLoaded = page.getByText('Sessions loaded', exact);
  const attached = { state: 'attached' as const };
  await sessionsLoaded.waitFor(attached);
  await page.keyboard.press('Control+n');
  const draft = page.getByText('Draft', exact);
  await draft.waitFor();
  // Wait for a real reply so the chat is ready to read before checking access.
  await sendUploadedMessage(page, 'Hello.', 'Hello from your computer.');
  const address = new URL(page.url());
  const conversationId = address.searchParams.get('conversation');
  assert(conversationId);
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
