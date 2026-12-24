/** @file Check provider rows, model prices, task routing and saved change receipts. */
import { z } from 'zod';

const id = z.string().min(1);
const factSchema = z.object({ changeId: id, time: z.string(), revision: z.number(),
  outcome: z.string(), attemptId: id.optional(), model: id.optional(),
  settledCents: z.number().int().optional() });
/** Read one connection and its saved verification evidence for the settings page. */
const providerSchema = z.object({ providerId: id, provider: z.enum(['openai', 'anthropic']),
  name: z.string(), revision: z.number().int(), position: z.number().int(),
  saved: factSchema.optional(), reachable: factSchema.optional(),
  modelAnswer: factSchema.optional(),
  enabledModels: z.array(id), status: z.string() });
/** List the connections and tell the viewer whether grant information is available. */
const providersSchema = z.object({ rows: z.array(providerSchema), loadedAt: z.string(),
  access: z.object({ grantsAvailable: z.boolean(), reason: z.string() }) });
/** Read the price table, model names and task choices shown with a connection. */
const registrySchema = z.object({
  priceTableId: id,
  models: z.array(z.object({ id, retired: z.boolean().optional() })),
  taskRouting: z.record(z.string(), z.object({ model: id, reason: z.string() })) });
/** Keep the result of a provider change and any progress reported by the readers. */
const receiptSchema = z.object({ status: z.literal('appended'), providerId: id.optional(),
  revision: z.number().int().optional(), operation: z.string().optional(),
  sequence: z.number().int().optional(), changeId: id.optional(), clearKey: z.boolean().optional(),
  projection: z.object({ content: z.string(), iam: z.string() }).optional(),
  currentRevision: z.number().int().optional(), verificationValid: z.boolean().optional(),
  outcome: z.string().optional() });
/** Read the connections returned when an administrator requests provider details. */
const responseSchema = z.object({ rows: z.array(providerSchema) });

export {
  receiptSchema as providerChangeReceiptSchema,
  responseSchema as providerDetailsSchema,
  providersSchema as providerListSchema,
  registrySchema as providerRegistrySchema,
  providerSchema as providerRowSchema,
};
