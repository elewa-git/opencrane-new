/** @file Name the saved changes, acknowledgements and competing operations in delivery tests. */

/** Keep the expected effects independent of the production command and the tool response. */
export const DeliveryExample = {
  /** Save a fact, without changing a preference. */
  Fact: 'fact',
  /** Replace a fact at the loaded revision. */
  Corrected: 'memory.corrected',
  /** Hide the fact identified by the command. */
  Forgotten: 'memory.forgotten',
  /** Confirm removal of the old content. */
  Cleaned: 'memory.cleanup_recorded',
  /** Acknowledge a change before cleanup finishes. */
  Accepted: 'accepted',
  /** Indicate that the corrected content is still current. */
  Current: 'current',
  /** Wait for old content to be erased. */
  Pending: 'pending',
  /** Report that the service could not confirm cleanup. */
  Unavailable: 'unavailable',
  /** Return no receipt when the command has no confirmed outcome. */
  Unconfirmed: 'unknown',
  /** Confirm that old text has been removed. */
  Erased: 'forgotten',
  /** Leave out a previously loaded dependency. */
  Omitted: 'omitted',
  /** Substitute another requester or scope. */
  Foreign: 'foreign',
  /** Change the target identified by the request. */
  Target: 'target',
  /** Address an earlier revision of the same fact. */
  OldTarget: 'old-target',
  /** Change the scope before the call arrives. */
  WrongCollection: 'scope',
  /** Withdraw access to the private keys. */
  KeyReadiness: 'key readiness',
  /** Remove the current caller. */
  Caller: 'caller',
  /** Move to a later turn generation. */
  Generation: 'generation',
  /** Change the saved tool review. */
  Review: 'review',
  /** Replace the thread attached to the caller. */
  Thread: 'thread',
  /** Supply a caller that was never registered. */
  ForgedCaller: 'forged-caller',
  /** Supply a thread that was never registered. */
  ForgedThread: 'forged-thread',
  /** Request a stop during the call. */
  Stop: 'stop',
  /** Close the turn before it can release a reply. */
  Closure: 'closure',
  /** Replace the current thread. */
  Replacement: 'replacement',
  /** Withdraw a member’s permission during a call. */
  Removal: 'removal',
  /** Change a different turn while this one remains current. */
  Unrelated: 'unrelated',
  /** Let the reply deadline expire after the save. */
  Deadline: 'deadline',
  /** Send a reply to the original requester only. */
  PrivateReply: 'private_reply',
  /** Use the same command when recovering a lost Forget reply. */
  ForgetCommandId: 'native-forget',
  /** Ask for the receipt after membership ends. */
  Removed: 'removed',
  /** Use a group scope instead of the requester’s personal scope. */
  Shared: 'shared',
  /** Read the saved command through a group-owned scope. */
  GroupOwned: 'shared scope',
  /** Identify the caller as the assistant acting for the requester. */
  Agent: 'agent',
  /** Supply evidence from the wrong Recall result. */
  Proof: 'proof',
  /** Ask to change a fact absent from the loaded set. */
  Unloaded: 'unloaded',
  /** Identify a separate turn on the same thread. */
  OtherTurn: 'another-turn',
  /** Read the private conversation stream. */
  Conversation: 'conversation-chat',
  /** Acknowledge the first save of a fact. */
  Saved: 'saved',
  /** Read the recorded catalogue for Memory. */
  Catalogue: 'mcp-memory',
  /** Append a Computer report during the final read. */
  Report: 'report',
  /** Withdraw a tool grant. */
  Grant: 'grant',
  /** Change policy before releasing the reply. */
  Policy: 'policy',
  /** Require permission to change a fact. */
  Write: 'memory_write',
  /** Require permission to read saved facts. */
  Read: 'memory_read',
  /** Identify the built-in Memory server. */
  Server: 'memory',
} as const;
