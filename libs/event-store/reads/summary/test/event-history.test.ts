import { expect, test } from 'vitest';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { StoredEvent } from '@opencrane/event-store/contract';

function stored(sequence: number, subject: string, type: string, silo = 'north'): StoredEvent {
  const event = serverEvent({ silo, subject, type, data: {} });
  return { sequence, event };
}

const message = stored(5, 'conversation-chat', 'message.posted');
const close = stored(4, 'participation-chat', 'conversation.closed');
const member = stored(2, 'participation-chat', 'participant.added');

async function includesCloseInOrder() {
  const requests: unknown[] = [];
  async function* readStream(subject: string, start?: number, deadline?: number) {
    requests.push({ subject, start, deadline });
    if (subject === 'conversation-chat') yield await Promise.resolve(message);
    if (subject === 'participation-chat') {
      yield await Promise.resolve(member);
      yield await Promise.resolve(close);
    }
  }
  const rows = await history({ readStream }, 'conversation-chat', 'north', 18);
  expect(rows).toEqual([close, message]);
  expect(requests).toEqual([
    { subject: 'conversation-chat', start: 1, deadline: 18 },
    { subject: 'participation-chat', start: 1, deadline: 18 },
  ]);
}

test('interleaves only conversation closure and uses the original deadline', includesCloseInOrder);

async function refusesForeignSilo(foreignSubject: string) {
  async function* readStream(subject: string) {
    if (subject === foreignSubject) {
      yield await Promise.resolve(stored(1, subject, 'participant.added', 'south'));
    }
  }
  const result = history({ readStream }, 'conversation-chat', 'north');
  await expect(result).rejects.toThrow('Wrong silo');
}

test.each(['conversation-chat', 'participation-chat'])(
  'refuses another silo even in a filtered event on %s', refusesForeignSilo);

async function readsOneStream() {
  const requests: string[] = [];
  async function* readStream(subject: string) {
    requests.push(subject);
    yield await Promise.resolve(member);
  }
  const result = await history({ readStream }, 'participation-chat', 'north');
  expect(result).toEqual([member]);
  expect(requests).toEqual(['participation-chat']);
}

test('does not expand other stream types', readsOneStream);
