import type { MemoryToolReply } from '@opencrane/memory/tool-reply';

import type { remember } from './commands.ts';
import type { correct } from './correct.ts';
import type { forget } from './forget.ts';

/** Use the receipt of the command that ran, including an unconfirmed outcome. */
export type RememberReply = MemoryToolReply<Awaited<ReturnType<typeof remember>>>;

export type ChangeReceipt = Awaited<ReturnType<typeof correct>> | Awaited<ReturnType<typeof forget>>;
