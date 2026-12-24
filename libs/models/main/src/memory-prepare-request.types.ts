import type { MemoryContext } from '@opencrane/memory/tool-context';
import type { parseMemoryRequest } from './mcp.ts';

/** Prepare only tool calls with an input. Discovery and execution use different credentials. */
export type MemoryPreparationClaims = Omit<MemoryContext,
  'iat' | 'exp' | 'preparing' | 'preparationId' | 'inputGeneration' | 'operation'> & {
  operation: NonNullable<ReturnType<typeof parseMemoryRequest>['input']>['operation'];
  preparing: true;
};

/** The issuer signs the original preparation and bounds its lifetime separately. */
export type MemoryPreparationSigner =
  (claims: MemoryPreparationClaims, expiresAt: number) => Promise<string>;
