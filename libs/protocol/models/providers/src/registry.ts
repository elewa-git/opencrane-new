/** @file Check provider rows, model prices, task routing and saved change receipts. */
import { z } from 'zod';

import { providerServiceSchema } from '@opencrane/events-models-providers/choices';
import { appendStatusSchema } from '@opencrane/protocol-record-receipts/progress';

const text = z.string();
const id = text.min(1);
const optionalId = id.optional();
const optionalText = text.optional();
const flag = z.boolean();
const optionalFlag = flag.optional();
const number = z.number();
const integer = number.int();
const optionalInteger = integer.optional();

/** Keep each check with the provider change it describes and any settled cost. */
const factSchema = z.object({
  changeId: id,
  time: text,
  revision: number,
  outcome: text,
  attemptId: optionalId,
  model: optionalId,
  settledCents: optionalInteger,
});
const optionalFact = factSchema.optional();

/** Read one connection and its saved verification evidence for the settings page. */
export const providerRowSchema = z.object({
  providerId: id,
  provider: providerServiceSchema,
  name: text,
  revision: integer,
  position: integer,
  saved: optionalFact,
  reachable: optionalFact,
  modelAnswer: optionalFact,
  enabledModels: z.array(id),
  status: text,
});

const rows = z.array(providerRowSchema);
const access = z.object({ grantsAvailable: flag, reason: text });

/** List the connections and tell the viewer whether grant information is available. */
export const providerListSchema = z.object({ rows, loadedAt: text, access });

/** Read the connections returned when an administrator requests provider details. */
export const providerDetailsSchema = z.object({ rows });

const model = z.object({ id, retired: optionalFlag });
const taskRoute = z.object({ model: id, reason: text });

/** Read the price table, model names and task choices shown with a connection. */
export const providerRegistrySchema = z.object({
  priceTableId: id,
  models: z.array(model),
  taskRouting: z.record(text, taskRoute),
});

/** Keep provider progress text even if the reader reports a state Web has yet to recognise. */
const progress = z.object({ content: text, iam: text });

/** Keep the result of a provider change and any progress reported by the readers. */
export const providerChangeReceiptSchema = z.object({
  status: appendStatusSchema,
  providerId: optionalId,
  revision: optionalInteger,
  operation: optionalText,
  sequence: optionalInteger,
  changeId: optionalId,
  clearKey: optionalFlag,
  projection: progress.optional(),
  currentRevision: optionalInteger,
  verificationValid: optionalFlag,
  outcome: optionalText,
});
