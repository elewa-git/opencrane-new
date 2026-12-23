import type { budgetChoicesResponseSchema, budgetCommandSchema } from '@opencrane/protocol';
import type { z } from 'zod';
import type { SpendingReadState } from './spending-reads';

/** Submit limits against the exact budget sequence the editor received. */
export type BudgetCommand = z.input<typeof budgetCommandSchema>;

/** Keep only the checked fields returned for one group or assistant. */
export type Choice = z.infer<typeof budgetChoicesResponseSchema>['rows'][number];

/** Disable edits when the current budget is unavailable. */
export type BudgetEditorLoadState = SpendingReadState;

/** Identify the budget whose monthly limit is being edited. */
export const BudgetScope = {
  /** Edit the organisation limits and the default paying group. */
  Organisation: 'global',
  /** Set a separate monthly limit for one group. */
  PayingGroup: 'paying_group',
  /** Set a separate monthly limit for one shared assistant. */
  Assistant: 'assistant',
} as const;

/** Limit editor selections to supported budget scopes. */
export type BudgetScope = typeof BudgetScope[keyof typeof BudgetScope];

/** Show the current lookup separately from the budget save. */
export const ChoiceState = {
  /** Wait for a scope or the payment settings to open. */
  Idle: 'idle',
  /** Wait for a page of eligible groups or assistants. */
  Loading: 'loading',
  /** Offer only the choices returned for the selected scope. */
  Ready: 'ready',
  /** Offer a fresh lookup while membership changes are still being applied. */
  Applying: 'applying',
  /** Keep the current page available when a lookup fails. */
  Failed: 'failed',
} as const;

/** Only the active lookup may replace the choices. */
export type ChoiceState = typeof ChoiceState[keyof typeof ChoiceState];

/** Present a save outcome without losing an unconfirmed edit. */
export const BudgetEditorSaveState = {
  /** Keep a new editor available when the budget has loaded. */
  Idle: 'idle',
  /** Prevent another submission while a budget save is in flight. */
  Applying: 'applying',
  /** Show the saved limits after a checked response. */
  Confirmed: 'confirmed',
  /** Check the result before allowing another edit. */
  Unknown: 'unknown',
  /** Ask for a valid selection and amount before sending a command. */
  NeedsInput: 'needs_input',
  /** Keep the draft open so the admin can replace an unavailable choice. */
  ChoiceUnavailable: 'choice_unavailable',
} as const;

/** Select feedback for the most recent budget command. */
export type BudgetEditorSaveState = typeof BudgetEditorSaveState[keyof typeof BudgetEditorSaveState];

/** Point to the first amount that cannot be submitted as whole cents. */
export const InvalidAmount = {
  /** Keep the form free of validation messages. */
  None: '',
  /** Focus the monthly limit before checking the daily amount. */
  Monthly: 'monthly-ceiling',
  /** Point to the organisation’s daily limit. */
  Daily: 'daily-ceiling',
} as const;

/** Identify the field that needs the keyboard focus, if any. */
export type InvalidAmount = typeof InvalidAmount[keyof typeof InvalidAmount];
