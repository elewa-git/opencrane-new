/** @file Keep request identifiers consistent between tool admission and reply handling. */
import { z } from 'zod';

/** Use this JSON-RPC version in both requests and replies to the computer. */
export const jsonRpcVersion = '2.0';

/** Require the protocol version agreed with the installed client. */
export const toolProtocolVersion = '2026-07-28';

/** Send an empty mcp-name header when reading the catalogue without invoking a tool. */
export const inventoryToolName = '';

const text = z.string();
const maximumIdLength = 200;

/** Accept only an integer or the same bounded string that the caller provided. */
export const requestIdSchema = z.union([text.max(maximumIdLength), z.int()]);
