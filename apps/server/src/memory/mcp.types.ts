/** @file Describe what an assistant gets back from a call to a Memory tool. */
import type { MemoryToolReply } from '@opencrane/memory-tools/tool-reply';
import type { ChangeReceipt, RememberReply } from '@opencrane/memory-tool-writes/tool-receipts.types';
import type { listFacts } from '@opencrane/memory-history';
import type { recallProof } from '@opencrane/memory-recall/proof';

type FactPage = Awaited<ReturnType<typeof listFacts>>['page'];
type RecalledFacts = FactPage & { recallProof: ReturnType<typeof recallProof> };

/** Only recalled facts include the proof needed to refer to them in a later write. */
export type MemoryCallReply = RememberReply | MemoryToolReply<ChangeReceipt | RecalledFacts>;
