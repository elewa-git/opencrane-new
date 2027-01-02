/** @file Check the saved provider revision and positions used during direct and browser setup. */
import { z } from 'zod';

import { providerBindingSchema } from '@opencrane/events-models-providers';
import { providerChangeReceiptSchema } from '@opencrane/protocol-models-providers/registry';

import { providerDrainStatusSchema } from './chat-default.ts';

/** Use the saved event's kind when looking for the background worker's first choice. */
export const ProviderBindingKind = providerBindingSchema.shape.kind.enum;

const bindingSequence = z.int();
const bindingFields = {
  kind: providerBindingSchema.shape.kind,
  position: bindingSequence.positive(),
};
const bindingPosition = z.object(bindingFields);
const listFields = { rows: z.array(bindingPosition) };

/** The browser waits for the first saved choice before clicking Select. */
export const providerBindingPositionsSchema = z.object(listFields);

const selectionFields = {
  expectedProviderSequence: providerBindingSchema.shape.expectedProviderSequence,
};

/** Direct setup must send the provider and binding positions from the same read. */
export const providerSelectionPositionsSchema = providerBindingPositionsSchema.extend(selectionFields);

const drainFields = { revision: true, sequence: true, expectedProviderSequence: true } as const;

/** Keep all three positions from the same pause or switch-on check. */
export const providerDrainPositionsSchema = providerDrainStatusSchema.pick(drainFields);

const receiptFields = { status: true, operation: true, outcome: true, projection: true } as const;
const setupReply = providerChangeReceiptSchema.pick(receiptFields);
const revisionField = { revision: providerBindingSchema.shape.revision };

/** A later setup command needs the revision that was actually saved. */
export const providerSetupReceiptSchema = setupReply.extend(revisionField);
