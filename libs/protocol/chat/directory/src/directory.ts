/** @file Check conversation list pages, the welcome entry and changes to the saved list. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { chatConversationSchema } from '@opencrane/protocol-conversations/rows';
import { conversationListQuery } from '@opencrane/protocol-conversations-list/query';
import type { ChatConversation } from './directory.types.ts';

const welcomeEntry = 'welcome';
const welcomeRoute = '/welcome';
const welcomeTitle = 'Welcome';
const time = z.string();
const timestamp = time.datetime();
const position = z.int();

/** Recognise the welcome entry that takes a new member back to setup. */
export const welcomeListRowSchema = z.strictObject({
  kind: z.literal(welcomeEntry),
  welcomeId: chatIdSchema,
  route: z.literal(welcomeRoute),
  title: z.literal(welcomeTitle),
  createdAt: timestamp,
  activityAt: timestamp,
  unread: z.literal(0),
  archived: z.boolean(),
  archivePosition: position.nonnegative(),
});

const entry = z.union([chatConversationSchema, welcomeListRowSchema]);
const cursor = conversationListQuery.shape.cursor.unwrap();
const nextPage = cursor.nullable();

/** Check list entries and the optional cursor for the next page. */
export const chatListWithWelcomeSchema = z.object({
  rows: z.array(entry),
  nextCursor: nextPage.optional(),
});

type ListPage = z.infer<typeof chatListWithWelcomeSchema>;
type ListRow = ListPage['rows'][number];

/** Keep the setup entry out of a list that expects only conversations. */
function isConversationRow(row: ListRow): row is ChatConversation
{
  return row.kind !== welcomeEntry;
}

const changedList = 'list_changed';

/** Let a reader restart once after a saved change has invalidated its page cursor. */
export const chatListChangedSchema = z.object({ status: z.literal(changedList) });

/** Preserve the cursor when an older client needs only conversation entries. */
function legacyChatRows(reply: ListPage)
{
  const rows = reply.rows.filter(isConversationRow);
  return { ...reply, rows };
}

/** Give callers that expect conversations a page without the separate welcome entry. */
export const chatListSchema = chatListWithWelcomeSchema.transform(legacyChatRows);

const titleWordLimit = 4;
const titleLengthLimit = 24;
const untitledSession = 'personal-session';
const titleWords = /[\p{L}\p{N}]+/gu;
const trailingHyphens = /-+$/;

/** Build the session title from the first message without saving separate business state. */
export function sessionSlug(text: string): string
{
  const lowerCase = text.toLowerCase();
  const words = lowerCase.match(titleWords);
  if (!words)
    return untitledSession;
  const selected = words.slice(0, titleWordLimit);
  const joined = selected.join('-');
  const shortened = joined.slice(0, titleLengthLimit);
  const title = shortened.replace(trailingHyphens, '');
  return title || untitledSession;
}
