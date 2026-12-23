/** Keep the current setup step when the provider is refreshed. */
export type SetupStep = 'provider' | 'key' | 'verify' | 'models' | 'access' | 'done';
/** Consent applies to exactly one model, provider revision and set of prices. */
export type ModelTestConsent = {
  providerId: string; revision: number; model: string; priceTableId: string;
};
/** Keep the request id until the server can confirm the outcome. */
export type PendingChange = {
  commandId: string; expectedRevision: number; operation: string; notRecorded?: boolean;
};
/** Track pending commands independently for each connection. */
export type PendingChanges = Record<string, PendingChange>;
/** Keep the provider choice and the entered name together. */
export type ProviderDraft = { provider: 'openai' | 'anthropic'; name: string };
/** A denied read clears saved details. A failed refresh can keep the previous rows. */
export type LoadState = 'loading' | 'ready' | 'failed' | 'retrying' | 'access' | 'forbidden';

/** Let provider commands request focus and navigation without holding page elements. */
export interface ProviderView
{
  /** Read the provider requested by the current overview link. */
  requestedId: () => string | null;
  /** Keep a new connection visible when the address names an earlier provider. */
  showProvider: (providerId: string) => void;
  /** Wait for the next step to appear before announcing its heading. */
  focusStep: () => void;
  /** Forget the original button after the dialog closes. */
  clearOpener: () => void;
  /** Put focus on the chosen connection’s chat controls after setup. */
  focusChat: (providerId: string) => void;
}
