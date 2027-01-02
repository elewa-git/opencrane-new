/** @file Identify browser requests that the chat fixtures can answer without starting Server. */

/** Match the paths a browser should request, independently of the app’s network helpers. */
export const ChatEndpoint = {
  /** Read the signed-in member. */
  Account: '/auth/me',
  /** Read the current assistant and its availability. */
  Context: '/api/chat',
  /** Search for a colleague to message. */
  Colleagues: '/api/chat/colleagues',
  /** Search the groups the member can reach. */
  Groups: '/api/chat/groups',
  /** Open an existing conversation or request a new one. */
  Conversations: '/api/conversations',
  /** Detect an unexpected request to a model during a colleague chat. */
  Responses: '/v1/responses',
} as const;
