/** @file Describe independent Computer messages, recorded changes and timing cases for replay. */

/** Refuse a different payload with the same Computer sequence. */
export const alreadyUsed = 'Report sequence reused';

/** Refuse a report that skips its predecessor. */
export const missingReport = 'Report sequence gap';

/** Load the first colleague’s message history. */
export const aliceChat = 'conversation-alice';

/** Identify the request sent by Bob. */
export const bobTurn = 'message-bob';

/** Post a fresh turn after the Computer becomes idle. */
export const nextMessage = 'next-message';

/** Identify the request sent by Alice. */
export const aliceTurn = 'message-alice';

/** Fail the first read of the last event position. */
export const headFailure = 'head';

/** Make the first attempt to install a Computer credential fail. */
export const credentialFailure = 'credentials';

/** Interrupt the conversation lookup in PostgreSQL. */
export const tableFailure = 'table';

/** Interrupt loading of the current conversation. */
export const historyFailure = 'history';

/** Check the new request beside already finished chats. */
export const freshTurn = 'message-fresh';

/** Keep the first assistant’s Computer events separate from the conversation. */
export const computerStream = 'computer-assistant';

/** Look up ownership of the assistant that can start the turn. */
export const assistantStream = 'assistant-assistant';

/** Check whether a Computer has been assigned to the new conversation. */
export const unclaimedChat = 'conversation-unclaimed';

/** Identify a request sent to a team assistant. */
export const teamTurn = 'message-team';

/** Keep the newly posted chat separate from completed conversations. */
export const freshChat = 'conversation-fresh';

/** Keep the second Computer available for unrelated turns. */
export const otherComputer = 'other-computer';

/** Identify the Computer running the first assistant. */
export const computerIdExample = 'computer';

/** Choose the second assistant as a separate delivery target. */
export const otherAssistant = 'other-assistant';

/** Observe a successful save without an injected interruption. */
export const noFailure = 'none';

/** Wake the Computer after the requester has decided. */
export const approvalSettled = 'approval_settled';

/** Send the next turn to Bob while an approval is pending. */
export const nextBobTurn = 'next-bob';

/** Keep a turn waiting until its approval has been decided. */
export const approvalWaiting = 'approval_waiting';

/** Allow the exact call the member reviewed. */
export const approved = 'approved';

/** Refuse a request for lack of available funds. */
export const budgetLimit = 'budget';

/** Prevent a cancelled request from resuming. */
export const cancelled = 'cancelled';

/** Observe cancellation in the saved approval history. */
export const approvalCancelled = 'approval.cancelled';

/** Expect the provider model chosen when the turn started. */
export const providerModel = 'gpt-6-luna';

/** Bind provider changes to an assistant even when the model is paused. */
export const assistantBinding = 'assistant';

/** Identify the assistant on the first Computer. */
export const assistantIdExample = 'assistant';

/** Represent an assistant that may currently run. */
export const active = 'active';

/** Represent an assistant suspended by an administrator. */
export const paused = 'paused';

/** Show the reason Server refused work while the assistant was paused. */
export const pauseMessage = 'Paused by an administrator';

/** Interrupt the request before the new fact is saved. */
export const beforeChange = 'before';

/** Close the conversation as soon as the start is recorded. */
export const afterSave = 'saved';

/** Close the conversation while storing the admitted turn. */
export const duringAppend = 'append';

/** Close the conversation while preparing private context. */
export const duringContext = 'context';

/** Close the conversation during credential issuance. */
export const duringToken = 'token';

/** Distinguish the active turn from an earlier request. */
export const currentTurn = 'current-alice';

/** Lose the acknowledgement after saving a change. */
export const afterChange = 'after';

/** Apply a budget limit to the group funding this request. */
export const payingGroup = 'paying_group';

/** Identify the durable admission decision. */
export const decisionRecorded = 'decision.recorded';

/** Reject a turn when its spending limit does not allow it. */
export const deny = 'deny';

/** Report that the turn would exceed the remaining budget. */
export const budgetExhausted = 'budget_exhausted';

/** Detect whether the refused turn reserved any money. */
export const budgetReserved = 'budget.reserved';

/** Remove the credential when the private session ends. */
export const emptyCredential = '';

/** Confirm that private context was ready before shutdown. */
export const prepared = 'prepared';

/** Allow the same daily limit for every replay fixture. */
export const dailyCeilingCents = 2_000;

/** Keep the installation limit unchanged between the original attempt and recovery. */
export const ceilingCents = 20_000;

/** Observe the request to wake the Computer after a new message. */
export const resumedComputer = 'computer.resumed';
