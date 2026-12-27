import type { z } from 'zod';
import type { toolPublicationStatusSchema } from '@opencrane/protocol-tools-publication';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { IntegrationsResponse } from '@opencrane/protocol-tools-register/types';
import type { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

/** Distinguish status checks from the list and policy reads that supply their context. */
export type PublicationRead =
  | IntegrationsResponse
  | ToolPolicy
  | z.output<typeof toolPublicationStatusSchema>;

/** Include partial evidence so a status word alone can never make a test pass as ready. */
export type ReviewReply =
  | PublicationRead
  | z.output<typeof appendReceiptSchema>
  | { status: 'conflict' }
  | { status: 'ready'; changeRef: string }
  | { status: 'applying' | 'unknown'; changeRef: string; stage: string; reason: string };
