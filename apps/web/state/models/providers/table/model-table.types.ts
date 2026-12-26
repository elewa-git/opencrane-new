/** @file Collect the separate checks used to explain model access and usage in the table. */

import type { z } from 'zod';
import type { ModelAccessResponse } from '@opencrane/protocol-models-access/types';
import {
  modelBindingSchema as bindingSchema,
  type modelAssistantsSchema as assistantsSchema,
} from '@opencrane/protocol-models-providers/model-usage';

/** Ignore a paused model choice when checking which assistants need access. */
export const BindingState = bindingSchema.shape.state.enum;

/** Check both assistant choices and defaults when deciding who needs a grant. */
export type Binding = z.infer<typeof bindingSchema>;
/** Keep the saved ID even when an assistant name is missing. */
export type Assistant = z.infer<typeof assistantsSchema>['rows'][number];
/** Keep incomplete checks distinct from a verified empty list. */
export type Details = {
  /** Look up each model’s grants without assuming an unread list is empty. */
  access: Map<string, ModelAccessResponse>;
  /** Show selected chat defaults once their bindings are available. */
  bindings?: Binding[] | undefined;
  /** Identify assistants by name when their details are available. */
  assistants?: Assistant[] | undefined;
};

/** Distinguish a lost session from an access refusal when clearing the provider page. */
export const Denial = {
  /** The browser needs a new session before it can load grants. */
  Access: 'access',
  /** The current member does not have permission to manage models. */
  Forbidden: 'forbidden',
} as const;

/** Explain why the table had to clear every row. */
export type Denial = typeof Denial[keyof typeof Denial];
