/** @file Keep the expected access changes and refusal replies independent of the server. */

/** Forward a permission check whose URL has no path. */
export const proxyRoot = '/';

/** Look up the membership that grants Alice access. */
export const aliceMembership = 'member-alice';

/** Record a failed request for Computer consent. */
export const nativeConsentRefused = 'agent.native_consent_refused';

/** Explain why the Computer declined to ask for consent. */
export const unsupportedConsent = 'unsupported_native_consent';

/** Record an unsupported Computer request. */
export const nativeRequestRefused = 'agent.native_request_refused';

/** Ask the Computer to run a shell command. */
export const shellRequest = 'shell';

/** Refuse the requested Computer operation. */
export const declinedRequest = 'declined';

/** Record when the assistant’s tool completed. */
export const toolCallFinished = 'agent.tool_call_finished';

/** Record when the assistant began its tool call. */
export const toolCallStarted = 'agent.tool_call_started';

/** Identify the first message after permissions take effect. */
export const afterRecovery = 'After access catches up';

/** Record the file a member sent. */
export const fileUploaded = 'file.uploaded';

/** Confirm that a Computer received the file. */
export const fileDelivered = 'file.delivered';

/** Identify the initial organisation owner. */
export const ownershipSeeded = 'ownership.seeded';

/** Read the session history shared by the assistant and its owner. */
export const agentConversation = 'conversation-agent';

/** Close the socket when the reader loses permission. */
export const conversationRefused = 'conversation_refused';

/** Look up the membership that grants Bob access. */
export const bobMembership = 'member-bob';

/** Read desktop permission before the chat table catches up. */
export const coldDesktop = 'conversation-cold-desktop';

/** Identify the tool action that only its requester should see. */
export const reviewedWork = 'Send report';

/** Remove the person who started the side conversation. */
export const creatorMembership = 'creator membership';

/** Read saved messages for the selected conversation. */
export const messagesRoute = 'messages';

/** Check which files the reader can download. */
export const filesRoute = 'files';

/** Recover the saved result of a change. */
export const changesRoute = 'changes';

/** Identify an answer that arrived after closure. */
export const lateAnswer = 'Late answer';

/** Keep a denied tool call from producing a public reply. */
export const rejectedCall = 'deny';

/** Refuse the request because the account has reached its limit. */
export const budgetExhausted = 'budget_exhausted';
