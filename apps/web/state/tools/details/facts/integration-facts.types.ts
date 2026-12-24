/** @file Describe each connection check on a tool or model card. */

import { PresentationState } from '../../../../src/app/core/presentation.types';

/**
 * Keep a failed policy read separate from a failed register read.
 * The card may still have a dated register entry in either case.
 */
export const ToolsReadState = {
  /** Wait for the current policy before drawing a conclusion. */
  Loading: 'loading',
  /** The current policy is available for comparison with the register. */
  Loaded: 'loaded',
  /** The register was available but the policy could not be read. */
  Failed: PresentationState.Failed,
  /** The register itself could not be refreshed. */
  ListFailed: 'list-failed',
} as const;

/** Describe the latest attempt to read the tool policy for this integration. */
export type ToolsReadState = typeof ToolsReadState[keyof typeof ToolsReadState];

/** Display one checked fact with its evidence and available recovery action. */
export interface IntegrationFact {
  /** Name the aspect of this connection being described. */
  label: string;
  /** Choose the presentation for the current state. */
  kind: PresentationState;
  /** Show the member the latest checked result. */
  value: string;
  /** Explain which saved detail supports the displayed result. */
  evidence: string;
  /** Offer another attempt only when the original result permits it. */
  safeToRetry?: boolean;
}
