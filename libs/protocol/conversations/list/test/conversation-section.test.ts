/** @file Check the section values stored in links independently of the browser code. */
import { assert, it } from 'vitest';

import { ConversationSection } from '@opencrane/protocol-conversations-list/sections';

/** Keep links made before a deployment usable afterwards. */
function recordedSections()
{
  assert.equal(ConversationSection.Recent, 'recent');
  assert.equal(ConversationSection.Archived, 'archived');
}

it('recognises both saved sections in a link', recordedSections);
