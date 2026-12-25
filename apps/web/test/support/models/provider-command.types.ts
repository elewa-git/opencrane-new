import { z } from 'zod';
import type { providerChatBindingsSchema, providerDrainStatusSchema } from '@opencrane/protocol-models-chat-default';
import type {
  providerListSchema,
  providerDetailsSchema,
  providerChangeReceiptSchema,
  providerRegistrySchema,
} from '@opencrane/protocol-models-providers/registry';

/** Serve the same provider data as the registry, including refusals and test results. */
export type ProviderSample =
  | z.output<typeof providerListSchema>
  | z.output<typeof providerDetailsSchema>
  | z.output<typeof providerRegistrySchema>
  | z.output<typeof providerChatBindingsSchema>
  | z.output<typeof providerDrainStatusSchema>
  | z.output<typeof providerChangeReceiptSchema>
  | { status: 'refused' | 'not_found' | 'unavailable'; reason?: string | undefined }
  | { status: 'pass'; attemptId: string; revision: number };

/** Check the fields the browser actually posts, including prices and reviewed positions. */
export const providerCommand = z.strictObject({
  commandId: z.string(),
  expectedRevision: z.number(),
  action: z.string().optional(),
  provider: z.string().optional(),
  providerId: z.string().optional(),
  name: z.string().optional(),
  key: z.string().optional(),
  models: z.array(z.string()).optional(),
  model: z.string().optional(),
  priceTableId: z.string().optional(),
  consent: z.boolean().optional(),
  expectedBindingSequence: z.number().optional(),
  expectedSourceRevision: z.number().optional(),
  expectedProviderSequence: z.number().optional(),
  expectedDrainSequence: z.number().optional(),
});

/** Keep the command id available for matching the original receipt. */
export type SeenProviderCommand = z.output<typeof providerCommand>;
