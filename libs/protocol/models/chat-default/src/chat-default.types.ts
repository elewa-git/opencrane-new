/** @file Describe the exact switch to managed calls that Server and Web must agree on. */
import type { z } from 'zod';
import type { providerSwitchOnCommandSchema } from './chat-default.ts';

/** Require both saved positions when an administrator starts managed calls. */
export type ProviderSwitchOnCommand = z.infer<typeof providerSwitchOnCommandSchema>;
