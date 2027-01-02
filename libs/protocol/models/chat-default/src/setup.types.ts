/** @file Describe the provider choices, pause and saved receipt used by setup clients. */
import type { z } from 'zod';

import type { providerBindingPositionsSchema, providerDrainPositionsSchema } from './setup.ts';
import type { providerSetupReceiptSchema } from './setup.ts';

/** Keep only the fields read when waiting for the first chat default. */
export type ProviderBindingPositions = z.infer<typeof providerBindingPositionsSchema>;

/** Use the saved provider revision and both event positions when enabling calls. */
export type ProviderDrainPositions = z.infer<typeof providerDrainPositionsSchema>;

/** Identify the original change after a setup reply is lost. */
export type ProviderSetupReceipt = z.infer<typeof providerSetupReceiptSchema>;
