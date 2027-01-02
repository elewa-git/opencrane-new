/** @file Describe the requests and deliberately incorrect claims sent by Memory tests. */

import type { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import type { remember } from '@opencrane/memory-changes/commands';
import type { MemoryContext, ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import type { MemoryTool } from '../../../../memory/mcp/examples.ts';
import type { memoryCatalogue } from '../../catalogue.ts';
import type { call, headers, metadata } from '../fixture.ts';

/** Change only the operation and arguments while keeping the active thread. */
export type ChangeOperation = typeof MemoryTool.Correct | typeof MemoryTool.Forget;

/** Send only requests that require a prior lookup. */
export type PreparedOperation = typeof MemoryTool.Recall | ChangeOperation;

type ChangeBody = Omit<typeof call, 'params'> & {
  params: {
    name: ChangeOperation;
    _meta: typeof metadata;
    arguments: ChangeInput;
  };
};

/** Prepare a signed change with its selected catalogue and protocol headers. */
export type ChangeRequest = {
  /** Carry one test command including deliberately malformed fields. */
  body: ChangeBody;
  /** Identify the tool at the HTTP boundary. */
  requestHeaders: typeof headers;
  /** Pin the definitions reviewed at the time of the request. */
  catalogue: typeof memoryCatalogue;
};

/** Exercise preparation before signing either Recall or an amendment. */
export type PreparedRequest = typeof call | ChangeRequest['body'];

/** Carry the backend and turn bindings expected before final admission. */
export type RecallClaims = ThreadIdentity & Pick<MemoryContext,
  'operation' | 'scopes' | 'contentAccess' | 'bodyDigest' | 'callId' | 'requestId' |
  'contextPosition' | 'dispatch'>;

/** Change only the selected parts of a signed claim for a refusal case. */
export type ChangedClaims = Partial<Omit<RecallClaims, 'contentAccess'>> & {
  /** Allow a negative test to claim a sharing mode the service must reject. */
  contentAccess?: string;
};

type FactFields = ReturnType<typeof memoryWrittenDataSchema.parse>;
type Correction = Partial<Pick<FactFields, 'kind' | 'pinned' | 'expiresAt' | 'dependsOn'>>;

/** Include extra fields only in tests that check strict argument validation. */
export interface ChangeInput extends Correction
{
  /** Identify the collection being changed. */
  scopeId: string;
  /** Select the previously delivered fact. */
  memoryId: string;
  /** Reuse this identity to test recovery of the original receipt. */
  commandId: string;
  /** Refuse another version of the same fact. */
  expectedRevision: number;
  /** Bind the target to a specific turn. */
  recallProof: string;
  /** Correct the text without supplying new sources. */
  text?: string;
  /** Try to supply a human source in an assistant command. */
  sources?: [];
  /** Attempt to smuggle an unsupported field through the parser. */
  unexpected?: boolean;
}

/** Keep the full reply when testing a lost answer or successful recovery. */
export type RememberReply = { result: { structuredContent: Awaited<ReturnType<typeof remember>> } }
  | { status: string };
