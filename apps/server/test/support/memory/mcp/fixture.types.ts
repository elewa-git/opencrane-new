/** @file Keep the original encrypted fact and MCP headers on the real Memory request. */

import type { memoryKeys } from '@opencrane/projections-memory-key-custody';

/** Pass only the key reference and ciphertext to the test projection. */
export type EncryptedFact = Parameters<ReturnType<typeof memoryKeys>['decrypt']>[1];

/** Bind each Memory request to its method and tool, including a forged test context. */
export type MemoryHeaders = {
  /** Choose the MCP wire version. */
  'mcp-protocol-version': string;
  /** Distinguish inventory requests from calls. */
  'mcp-method': string;
  /** Identify the operation whose permissions are checked. */
  'mcp-name': string;
  /** Submit the context to be replaced or verified. */
  'x-memory-context': string;
};
