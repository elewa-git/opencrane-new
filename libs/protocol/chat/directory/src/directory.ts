/** @file Check conversation list pages, the welcome entry and changes to the saved list. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { chatConversationSchema } from '@opencrane/protocol-conversations/rows';

/** Recognise the welcome entry that takes a new member back to setup. */
export const welcomeListRowSchema = z.strictObject({
  kind: z.literal('welcome'), welcomeId: chatIdSchema, route: z.literal('/welcome'),
  title: z.literal('Welcome'), createdAt: z.string().datetime(),
  activityAt: z.string().datetime(), unread: z.literal(0),
  archived: z.boolean(), archivePosition: z.int().nonnegative(),
});
/** Describe the setup entry shown alongside a member’s conversations. */
export type WelcomeListRow = z.infer<typeof welcomeListRowSchema>;
/** Check list entries and the optional cursor for the next page. */
export const chatListWithWelcomeSchema = z.object({ rows: z.array(z.union([
  chatConversationSchema, welcomeListRowSchema,
])), nextCursor: z.string().max(2000).nullable().optional() });
/** Describe an ordinary conversation the member can open from the list. */
export type ChatConversation = z.infer<typeof chatConversationSchema>;
type ListRow = z.infer<typeof chatListWithWelcomeSchema>['rows'][number];
/** Keep the setup entry out of a list that expects only conversations. */
function isConversationRow(row: ListRow): row is ChatConversation {
  return row.kind !== 'welcome';
}
/** Let a reader restart once after a saved change has invalidated its page cursor. */
export const chatListChangedSchema = z.object({ status: z.literal('list_changed') });

/** Give callers that expect conversations a page without the separate welcome entry. */
export const chatListSchema = chatListWithWelcomeSchema.transform(function legacyChatRows(reply) {
  const rows = reply.rows.filter(isConversationRow);
  return { ...reply, rows };
});

/** A title is a display of the first message, never separately stored business state. */
export function sessionSlug(text: string): string {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 4).join('-').slice(0, 24).replace(/-+$/, '') || 'personal-session';
}
