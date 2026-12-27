/** @file Prepare signed viewing requests and the memberships used by shared desktop tests. */

import { encodeSession } from '@opencrane/auth-sessions';
import type { AuthConfig } from '@opencrane/auth/config';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { computerClaimed, computerReady } from '@opencrane/events-computers/lifecycle';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { PrincipalKind } from '@opencrane/events-envelope';
import { teamCreated } from '@opencrane/events-people-membership';
import { viewRequestHeader, viewRequestMarker } from '@opencrane/protocol-computers-viewing/values';
import type { viewFixture } from './view-fixture.ts';

type Fixture = Awaited<ReturnType<typeof viewFixture>>;

const defaultViewer = 'alice';
const teamMemberAdded = 'team.member_added';
const sessionLifetimeSeconds = 300;
const millisecondsPerSecond = 1000;

/** Give the selected test member a short session and mark the request as a desktop view. */
export function viewHeaders(config: AuthConfig, sub = defaultViewer)
{
  const now = Math.floor(Date.now() / millisecondsPerSecond);
  const exp = now + sessionLifetimeSeconds;
  const session = { sub, orgId: 'org-test', roles: [], authTime: 1, exp };
  const cookie = encodeSession(config, session);
  const origin = new URL(config.redirectUri).origin;
  return {
    origin,
    [viewRequestHeader]: viewRequestMarker,
    cookie: config.cookieName + '=' + cookie,
  };
}

/** Apply team membership before the test opens a shared desktop. */
export async function teamViewChat({ append }: Fixture)
{
  const sales = { teamId: 'sales', name: 'Sales', createdBy: 'alice' };
  await append('team-sales', teamCreated, sales, true);
  const alice = { teamId: 'sales', memberId: 'alice', addedBy: 'alice' };
  await append('team-sales', teamMemberAdded, alice, true);
  const bob = { teamId: 'sales', memberId: 'bob', addedBy: 'alice' };
  await append('team-sales', teamMemberAdded, bob, true);
  const assistant = {
    assistantId: 'team-sales', ownerId: 'sales', kind: AssistantKind.Team, payingGroupId: 'sales',
  };
  await append('assistant-team-sales', AssistantEventType.Created, assistant, true);
  const computer = { assistantId: 'team-sales', computerId: 'team-desktop', generation: 1 };
  const claim = { ...computer, sandboxUid: 'sandbox', tokenId: 'token:test' };
  await append('computer-team-sales', computerClaimed, claim);
  const ready = { ...computer, podUid: 'pod' };
  await append('computer-team-sales', computerReady, ready);
  const conversation = {
    conversationId: 'team-session', assistantId: 'team-sales', createdBy: 'alice',
    mode: ConversationMode.Assistant, payingGroupId: 'sales',
  };
  await append('conversation-team-session', ConversationEventType.Created, conversation, true);
}

/** Tie both child memberships to the positions saved in the parent conversation. */
export async function sharedChildChat(fixture: Fixture)
{
  const { append, nats } = fixture;
  const parent = {
    conversationId: 'parent', createdBy: 'alice', mode: ConversationMode.Group,
    participantIds: ['alice', 'bob'],
  };
  const parentStream = 'conversation-parent';
  const parentEvent = await append(parentStream, ConversationEventType.Created, parent, true);
  const parentJoinPosition = await nats.store.head(parentStream);
  const parentJoin = { parentJoinEventId: parentEvent.id, parentJoinPosition };
  const initialJoins = [
    { participantId: 'alice', ...parentJoin },
    { participantId: 'bob', ...parentJoin },
  ];
  const message = {
    conversationId: 'parent', authorId: 'alice', authorKind: PrincipalKind.Human,
    utterance: 'Ask for help', contentType: MessageContentType.Text,
  };
  const source = await append(parentStream, ConversationEventType.MessagePosted, message);
  const sourcePosition = await nats.store.head(parentStream);
  const origin = {
    parentConversationId: 'parent', sourceMessageId: source.id, sourcePosition,
    intentEventId: 'intent', intentPosition: sourcePosition + 1, requestId: 'request',
    firstInputId: 'input',
  };
  const data = {
    conversationId: 'child', mode: ConversationMode.Assistant, contextKind: sharedChildContext,
    createdBy: 'alice', assistantId: 'assistant', payingGroupId: 'sales', initialJoins, origin,
  };
  await append('conversation-child', ConversationEventType.Created, data, true);
}
