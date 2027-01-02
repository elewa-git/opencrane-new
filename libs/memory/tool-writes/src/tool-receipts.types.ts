/** @file Limit the Memory tool reply to what the corresponding command can confirm. */
import type { MemoryToolReply } from '@opencrane/memory-tools/tool-reply';

import type { remember } from '@opencrane/memory-changes/commands';
import type { correct } from '@opencrane/memory-changes/correct';
import type { forget } from '@opencrane/memory-changes/forget';

/** Use the receipt of the command that ran, including an unconfirmed outcome. */
export type RememberReply = MemoryToolReply<Awaited<ReturnType<typeof remember>>>;

/** Preserve both correction and deletion results, including an interrupted command. */
export type ChangeReceipt = Awaited<ReturnType<typeof correct>> | Awaited<ReturnType<typeof forget>>;
