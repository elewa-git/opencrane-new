import type { listFacts } from '@opencrane/memory-history';
import type { correct } from '@opencrane/memory-changes/correct';
import type { forget } from '@opencrane/memory-changes/forget';
import type { remember } from '@opencrane/memory-changes/commands';
import type { recallProof } from '@opencrane/memory-recall/proof';

/** Private tools return the checked result without a second plain text copy. */
export type MemoryToolReply<Result> = {
  content: [];
  structuredContent: Result;
};

/** Use the receipt of the command that ran, including an unconfirmed outcome. */
export type RememberReply = MemoryToolReply<Awaited<ReturnType<typeof remember>>>;

export type ChangeReceipt = Awaited<ReturnType<typeof correct>> | Awaited<ReturnType<typeof forget>>;
type FactPage = Awaited<ReturnType<typeof listFacts>>['page'];
type RecalledFacts = FactPage & { recallProof: ReturnType<typeof recallProof> };

/** Only recalled facts include the proof needed to refer to them in a later write. */
export type MemoryCallReply = RememberReply | MemoryToolReply<ChangeReceipt | RecalledFacts>;
