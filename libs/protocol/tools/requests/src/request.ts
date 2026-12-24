/** @file Keep request identifiers consistent between tool admission and reply handling. */
import { z } from 'zod';

/** Use this JSON-RPC version in both requests and replies to the computer. */
export const jsonRpcVersion = '2.0';

const text = z.string();
const maximumIdLength = 200;

/** Accept only an integer or the same bounded string that the caller provided. */
export const requestIdSchema = z.union([text.max(maximumIdLength), z.int()]);
