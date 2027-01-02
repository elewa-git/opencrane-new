/** @file Give Gateway and its callers the same names for refused model and tool requests. */

/** Keep the private refusal reply consistent with the audit event across services. */
export const DecisionRefusal = {
  /** Record a request that failed before access could be established. */
  Request: 'request_refused',
  /** Give the caller the same reference as the audit event. */
  RequestIdHeader: 'x-request-id',
  /** Identify a refusal independently of the HTTP status. */
  DecisionHeader: 'x-opencrane-decision',
  /** Mark a denied request so the client can distinguish a denied call from a transport error. */
  Marker: 'refused',
  /** Keep private request data out of the response. */
  Message: 'Request refused or decision service unavailable',
  /** Leave the outcome uncertain when the refusal could not be saved. */
  AuditUnavailable: '{"error":"Decision audit unavailable"}',
} as const;
