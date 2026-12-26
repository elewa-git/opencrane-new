/** @file Check conversation list filters before Server looks up a member's chats. */
import { z } from 'zod';

import { ConversationSection } from './conversation-section.types.ts';

const maximumSearchLength = 100;
const maximumCursorLength = 2_000;
const minimumPageSize = 1;
const maximumPageSize = 50;
const defaultPageSize = 20;
const noSearch = '';

const choices = Object.values(ConversationSection);
const section = z.enum(choices);
const text = z.string();
const search = text.max(maximumSearchLength);
const cursor = text.max(maximumCursorLength);
const requestedSize = z.coerce.number();
const wholeSize = requestedSize.int();
const positiveSize = wholeSize.min(minimumPageSize);
const pageSize = positiveSize.max(maximumPageSize);

/** Check the member’s section, search text and page size before reading a list. */
export const conversationListQuery = z.strictObject({
  section: section.default(ConversationSection.Recent),
  q: search.default(noSearch),
  limit: pageSize.default(defaultPageSize),
  cursor: cursor.optional(),
});

/** Apply the same archive choice to visible chats and the member's welcome conversation. */
export function matchesSection(section: ConversationSection, archived: boolean): boolean
{
  const wantsArchived = section === ConversationSection.Archived;
  return archived === wantsArchived;
}
