import { z } from 'zod';

const id = z.string().min(1);
const factSchema = z.object({ changeId: id, time: z.string(), revision: z.number(),
  outcome: z.string(), attemptId: id.optional(), model: id.optional(),
  settledCents: z.number().int().optional() });
const providerSchema = z.object({ providerId: id, provider: z.enum(['openai', 'anthropic']),
  name: z.string(), revision: z.number().int(), position: z.number().int(),
  saved: factSchema.optional(), reachable: factSchema.optional(),
  modelAnswer: factSchema.optional(),
  enabledModels: z.array(id), status: z.string() });
const providersSchema = z.object({ rows: z.array(providerSchema), loadedAt: z.string(),
  access: z.object({ grantsAvailable: z.boolean(), reason: z.string() }) });
const registrySchema = z.object({
  priceTableId: id,
  models: z.array(z.object({ id, retired: z.boolean().optional() })),
  taskRouting: z.record(z.string(), z.object({ model: id, reason: z.string() })) });
const receiptSchema = z.object({ status: z.literal('appended'), providerId: id.optional(),
  revision: z.number().int().optional(), operation: z.string().optional(),
  sequence: z.number().int().optional(), changeId: id.optional(), clearKey: z.boolean().optional(),
  projection: z.object({ content: z.string(), iam: z.string() }).optional(),
  currentRevision: z.number().int().optional(), verificationValid: z.boolean().optional(),
  outcome: z.string().optional() });
const responseSchema = z.object({ rows: z.array(providerSchema) });

export {
  receiptSchema as providerChangeReceiptSchema,
  responseSchema as providerDetailsSchema,
  providersSchema as providerListSchema,
  registrySchema as providerRegistrySchema,
  providerSchema as providerRowSchema,
};
