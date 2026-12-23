import type { z } from 'zod';
import type {
  modelAssistantsSchema as assistantsSchema,
  modelBindingSchema as bindingSchema, ModelAccessResponse,
} from '@opencrane/protocol';

/** Check both assistant choices and defaults when deciding who needs a grant. */
export type Binding = z.infer<typeof bindingSchema>;
/** Keep the saved ID even when an assistant name is missing. */
export type Assistant = z.infer<typeof assistantsSchema>['rows'][number];
/** Keep incomplete checks distinct from a verified empty list. */
export type Details = { access: Map<string, ModelAccessResponse>; bindings?: Binding[] | undefined;
  assistants?: Assistant[] | undefined };
/** Distinguish a lost session from an access refusal when clearing the provider page. */
export type Denial = 'access' | 'forbidden';
