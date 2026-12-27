/** @file Verify the page contract without a service, a saved token or a shared signing secret. */
import { randomUUID } from 'node:crypto';

import { assert, it } from 'vitest';

import { conversationListCursor, ConversationListChanged } from '@opencrane/projections-pagination';

const identity = ['first-installation', 'member-a', 'recent', 'books', 20, 'revision-1', null];

/** Keep both positions, including a valid zero generation, when another reader opens the token. */
function continueFromSavedPosition()
{
  const secret = randomUUID();
  const first = conversationListCursor(secret, identity);
  const start = [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  assert.deepEqual(first.before, start);
  const token = first.next([0, 5]);
  const page = conversationListCursor(secret, identity, token);
  assert.deepEqual(page.before, [0, 5]);
}

/** Require both the original issuer and the original view before exposing a saved position. */
function rejectDifferentView()
{
  const secret = randomUUID();
  const page = conversationListCursor(secret, identity);
  const token = page.next([7, 91]);
  const other = randomUUID();
  const changed = ['first-installation', 'member-a', 'recent', 'music', 20, 'revision-1', null];

  /** Simulate another installation reading a token with the same filters. */
  function otherInstallation()
  {
    conversationListCursor(other, identity, token);
  }

  /** Simulate the caller starting a different search. */
  function anotherList()
  {
    conversationListCursor(secret, changed, token);
  }

  const restart = new ConversationListChanged();
  assert.equal(restart.name, 'Error');
  assert.equal(restart.message, '');
  assert.throws(otherInstallation, ConversationListChanged);
  assert.throws(anotherList, ConversationListChanged);
}

/** Reject invalid pairs even if the issuing code signed them by mistake. */
function rejectInvalidPositions()
{
  const secret = randomUUID();
  const page = conversationListCursor(secret, identity);
  const valid = page.next([2, 4]);
  const invalid = [
    '',
    valid + '.extra',
    page.next([-1, 3]),
    page.next([1, 0]),
    page.next([1, 1.5]),
  ];
  for (const cursor of invalid)
  {
    /** Do not treat a bad token as the first page. */
    function invalidContinuation()
    {
      conversationListCursor(secret, identity, cursor);
    }

    assert.throws(invalidContinuation, ConversationListChanged);
  }
}

it('continues from both signed positions', continueFromSavedPosition);
it('refuses another issuer or list', rejectDifferentView);
it('refuses malformed page tokens and invalid positions', rejectInvalidPositions);
