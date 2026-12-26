/** @file Accept an input reader from Server or a direct value from a private tool. */
import type { ZodSafeParseResult, ZodType } from 'zod';

/** Server waits for the command's permission check before opening the request body. */
type ReadRequest = <Output, Input>(validator: ZodType<Output, Input>) => ZodSafeParseResult<Output>;

/** Private tools supply a value directly. HTTP routes supply a reader. */
export type MemoryInput<Input> = Input | ReadRequest;
