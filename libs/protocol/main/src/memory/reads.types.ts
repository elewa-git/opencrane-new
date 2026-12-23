import type { z } from 'zod';
import type { memoryDetailSchema, memoryPageSchema, memoryScopesSchema } from './reads.ts';

export type MemoryScope = z.infer<typeof memoryScopesSchema>['scopes'][number];
export type MemoryPage = z.infer<typeof memoryPageSchema>;
export type MemoryPageFact = MemoryPage['facts'][number];
export type MemoryDetail = z.infer<typeof memoryDetailSchema>;
export type ReadableMemoryDetail = Exclude<MemoryDetail, { status: 'unavailable' }>;
export type MemoryFact = ReadableMemoryDetail['fact'];
export type MemorySource = ReadableMemoryDetail['sources'][number];
type AvailableSource = Extract<MemorySource, { status: 'available' }>;
export type MemorySourceReference = NonNullable<AvailableSource['reference']>;
