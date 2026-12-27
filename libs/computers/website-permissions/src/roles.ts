/** @file Identify the two private website listeners and the separate roles on each connection. */

/** Send only the operation addressed to one of these two services in this installation. */
export const WebsiteService = {
  /** Receive the request on Agent Gateway from Admin API. */
  Gateway: 'agent-gateway',
  /** Confirm the administrator's current access on Approver. */
  Approver: 'approver',
} as const;

/** Require a distinct certificate subject for each sender and listener. */
export const WebsiteRole = {
  /** Request a decision on behalf of the member identified by Admin API. */
  Admin: 'CN=opencrane-admin-api',
  /** Receive a website permission request on Gateway. */
  Gateway: 'CN=opencrane-website-gateway',
  /** Let Gateway forward only the website reference to Approver. */
  Reviewer: 'CN=opencrane-website-reviewer',
  /** Return the member and ownership positions checked by Approver. */
  Approver: 'CN=opencrane-website-approver',
} as const;
