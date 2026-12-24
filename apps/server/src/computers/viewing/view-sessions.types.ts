/** @file Tie a single-use desktop ticket to the member and browser allowed to redeem it. */

/** Bind one socket upgrade to a member, browser session and conversation. */
export type TicketIdentity = {
  /** Require the same browser session that requested this ticket. */
  cookie: string;
  /** Identify the member whose access Server checks again at upgrade. */
  memberId: string;
  /** Limit the viewer to the desktop associated with this chat. */
  conversationId: string;
  /** Link the start and end records for this view. */
  sessionId: string;
};

/** Record both deadlines when Server issues the ticket. */
export type ViewTicket = TicketIdentity & {
  /** Stop viewing by this time in Unix milliseconds even if access continues. */
  expires: number;
  /** Reject an unused ticket after this time in Unix milliseconds. */
  redeemBy: number;
};
