import { expect, it } from 'vitest';
import { readWorkspacePost } from '../support/conversations/workspace/workspace-command.validator.ts';

const sessions = '/api/conversations';
const messages = sessions + '/saved/messages';
const state = sessions + '/saved/state';

const creation = { id: 'create', conversationId: 'saved', mode: 'agent_session', assistantId: 'me' };
const send = {
  id: 'post', text: 'Read it', attachmentIds: ['upload'], executionMode: 'memory_free',
};
const stop = { id: 'stop', stopTurnId: 'post' };
const read = {
  id: 'read', action: 'read', joinEventId: 'join', throughPosition: 5, throughEventId: 'post',
};

function keepsRequestIdentity()
{
  expect(readWorkspacePost(sessions, JSON.stringify(creation))).toStrictEqual(creation);
  expect(readWorkspacePost(messages, JSON.stringify(send))).toStrictEqual(send);
  expect(readWorkspacePost(messages, JSON.stringify(stop))).toStrictEqual(stop);
  expect(readWorkspacePost(state, JSON.stringify(read))).toStrictEqual(read);
}

it('keeps the ids, options, join and receipt position of each workspace request', keepsRequestIdentity);

const invalid = [
  { route: messages, command: { id: 'x', text: 4 } },
  { route: messages, command: { ...stop, stopTurnId: 7 } },
  { route: messages, command: { ...send, attachmentIds: [false] } },
  { route: messages, command: { ...send, stopTurnId: 'post' } },
  { route: messages, command: creation },
  { route: sessions, command: send },
  { route: sessions, command: { ...creation, mode: 'direct' } },
  { route: sessions, command: { ...creation, assistantId: null } },
  { route: sessions, command: { ...creation, assistantId: '' } },
  { route: state, command: { ...read, throughPosition: 0 } },
  { route: '/other', command: stop },
  { route: '/other/messages', command: send },
  { route: sessions + '/state', command: read },
];

function refusesMalformedPost(example: (typeof invalid)[number])
{
  function readSubmittedBody()
  {
    return readWorkspacePost(example.route, JSON.stringify(example.command));
  }
  expect(readSubmittedBody).toThrow();
}

it.each(invalid)('rejects malformed commands and requests on the wrong route %j', refusesMalformedPost);
