/** @file Describe one saved model choice and how to recognise it. */
import type { z } from 'zod';

import type { providerBindingSchema } from '@opencrane/events-models-providers';

/** Hold the fields saved with a model choice. */
export type BindingPayload = z.infer<typeof providerBindingSchema>;

/** Hold a saved choice and where it was recorded. */
export type Choice = BindingPayload & {
  /** Give later changes the event they must expect to replace. */
  position: number;
};

/** Say who the choice is for and which task it serves. */
export type BindingIdentity = Pick<Choice, 'kind' | 'dependantId' | 'task'>;
