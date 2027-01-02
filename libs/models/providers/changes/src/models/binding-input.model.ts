/** @file Describe a checked model choice and what it applies to. */
import type { z } from 'zod';

import type { BindingIdentity } from './provider-choice.model.ts';
import type { commandSchema } from '../binding-command.schema.ts';

/** Hold a checked request with the assistant or installation it applies to. */
export type BindingInput = z.infer<typeof commandSchema> & BindingIdentity;
