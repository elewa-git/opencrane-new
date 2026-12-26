/** @file Keep the catalogue examples independent of the production discovery and review code. */

/** Describe the remote server seen by both discovery and dispatch. */
export const Discovery = {
  /** Return the full catalogue on every check. */
  Complete: 'complete',
  /** Allow one discovery reply to serve all callers. */
  Public: 'public',
  /** Send the initial request for server capabilities. */
  Discover: 'server/discover',
  /** Request the server’s list of available tools. */
  Tools: 'tools/list',
  /** Negotiate the same protocol version at discovery and dispatch. */
  Version: '2026-07-28',
  /** Install a server that requires no external account. */
  NoAccount: 'none',
  /** Name the installed server in saved policy and requests. */
  Server: 'fixture',
  /** Store changes to this server in one stream. */
  Stream: 'mcp-fixture',
  /** Save the result of the initial discovery. */
  Discovered: 'mcp.server_discovered',
  /** Store the discovery result for five minutes. */
  LifetimeMs: 300_000,
} as const;

const actionDescription = 'Read a record';

/** Keep the original tool description available for approval comparisons. */
export const readReview = {
  /** Tell the user which operation requires approval. */
  action: actionDescription,
  /** Describe the visible result. */
  consequence: 'Show the record',
  /** Identify the record in the request arguments. */
  targetArgument: 'id',
  /** Include the record identifier on the approval screen. */
  fields: ['id'],
  /** Allow approval without asking the user to sign in again. */
  stepUp: false,
};

/** Describe what a caller may do with a reviewed tool. */
export const ToolExample = {
  /** Identify the read tool in the catalogue. */
  Read: 'read',
  /** Accept named arguments. */
  Object: 'object',
  /** Run the reviewed tool without prompting. */
  Allow: 'allow',
  /** Require the member to confirm this use. */
  Ask: 'ask',
  /** Refuse any call until a valid review is saved. */
  Block: 'block',
} as const;
