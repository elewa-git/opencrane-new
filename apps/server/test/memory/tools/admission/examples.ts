/** @file Identify the caller and timing changes exercised during Memory tool preparation. */

/** Keep expected discovery messages independent of the Computer implementation. */
export const OfferExample = {
  /** Start a private conversation between a member and their assistant. */
  PersonalTurn: 'agent_session',
  /** Prepare the reviewed set together after checking each permission. */
  Combined: 'all',
  /** Bind a catalogue to the reviewed server revision. */
  Reviewed: 'mcp.server_reviewed',
  /** Interrupt the permission check after the catalogue read. */
  Authorisation: 'permission',
  /** Look up the receipt establishing membership. */
  Membership: 'membership',
  /** Remove administrator rights during an access check. */
  Demotion: 'demotion',
  /** Append an unrelated event while the command is being checked. */
  Activity: 'activity',
  /** Record the failure of the pending offer. */
  Rejected: 'rejected',
  /** Inspect which tools were actually offered. */
  Fulfilled: 'fulfilled',
  /** Use a server supplied by the installation. */
  Hosted: 'hosted',
  /** Wait for the Computer to discover the approved tool. */
  Pending: 'recall_pending',
  /** Supply the offered tool to the matching Computer. */
  Load: 'recall_load',
  /** Acknowledge one matching discovery request. */
  Loaded: 'recall_loaded',
  /** Ask to stop the turn while its tools are being checked. */
  Stop: 'Stop',
  /** Replace the loaded revision before the offer is released. */
  Corrected: 'corrected',
  /** Withdraw a loaded fact before the offer is released. */
  Forgotten: 'forgotten',
  /** Change the caller before a request is prepared. */
  BeforePreparation: 'before preparation',
  /** Change the caller before a reply is accepted. */
  BeforeCompletion: 'before completion',
  /** Change the caller during the last permission check. */
  DuringCompletion: 'during completion',
  /** Read the stream that owns the prepared turn. */
  Conversation: 'conversation-conversation',
} as const;
