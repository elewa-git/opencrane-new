/** @file Describe each connection check on a tool or model card. */

import type { PresentationState } from '../../../../src/app/core/presentation.types';

/** Distinguish a failed catalogue check from a failed read of the server list. */
export type ToolsReadState = 'loading' | 'loaded' | 'failed' | 'list-failed';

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
