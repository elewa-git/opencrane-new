/** @file Recognise the service result used by the website and saved catalogue rows. */

import { z } from 'zod';

const results = {
  /** The service needs initial setup. */
  not_configured: 'not_configured',
  /** The current draft has not taken effect. */
  draft: 'draft',
  /** A check is in progress. */
  checking: 'checking',
  /** A person must provide information or make a decision. */
  needs_input: 'needs_input',
  /** The last check completed successfully. */
  ready: 'ready',
  /** The check failed and returned a reason. */
  failed: 'failed',
  /** The check could not confirm the outcome. */
  unknown: 'unknown',
  /** Permission changed since the previous check. */
  access_changed: 'access_changed',
  /** The service is switched off. */
  disabled: 'disabled',
} as const;

/** Choose the status that accompanies the label and explanation for a saved check. */
export const sharedStateKindSchema = z.enum(results);
