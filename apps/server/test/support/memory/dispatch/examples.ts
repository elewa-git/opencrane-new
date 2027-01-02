/** @file Name the independent examples that drive Memory dispatch and renewal checks. */

/** Keep expected policy changes and dispatch outcomes independent of production. */
export const DispatchExample = {
  /** Route calls to the installed Memory server. */
  Hosted: 'hosted',
  /** Replace the running backend. */
  Generation: 'generation',
  /** Present a different tool definition. */
  Catalogue: 'catalogue',
  /** Report an unsuccessful discovery. */
  Failed: 'failed',
  /** Hold back a catalogue that could not be checked in time. */
  DiscoveryTimeout: 'discovery_timeout',
  /** Prevent dispatch pending a fresh review. */
  Hold: 'hold',
  /** Stop spending for the group paying for this turn. */
  PayingGroup: 'paying_group',
  /** Identify the fact loaded by the first recall. */
  PrivateFact: 'private-fact',
  /** Lose the reply after a successful write. */
  Saved: 'saved',
  /** Refuse access to the required backend. */
  Unavailable: 'unavailable',
  /** Make the key unavailable before delivery. */
  Key: 'key',
  /** End the active session. */
  Close: 'close',
  /** Close after recording the load. */
  AfterLoad: 'after loaded',
  /** Close before saving the prepared context. */
  BeforePreparation: 'before prepared',
  /** Close after preparation but before the load. */
  BeforeLoad: 'before loaded',
  /** Record the effect that was actually applied. */
  Observed: 'effect.observed',
  /** Charge the payer for completed work. */
  Settled: 'budget.settled',
  /** End work at the requester’s instruction. */
  Stopped: 'requester_stop',
  /** Stop work because no allowance remains. */
  Exhausted: 'allowance_exhausted',
  /** Use the fixture as a separate remote tool. */
  Remote: 'remote',
  /** Check the model route. */
  Model: 'model',
  /** Insert a change during the access check. */
  During: 'during',
  /** Insert a change after the access check. */
  After: 'after',
  /** Check the tool immediately before sending. */
  ToolSend: 'tool send',
  /** Simulate a scope whose latest position has moved backwards. */
  Backwards: 'backwards',
  /** Withhold part of the recorded scope history. */
  Incomplete: 'incomplete',
  /** End the requester’s membership. */
  MemberRemoved: 'member.removed',
  /** Change the active assistant’s settings. */
  SettingsChanged: 'assistant.settings_changed',
  /** Change the loaded facts during the last scope read. */
  ScopeRead: 'last_scope_read',
  /** Change the loaded facts after the last scope read. */
  AccessRead: 'final_access_read',
  /** Withdraw a context when permission changes. */
  AccessChanged: 'access_changed',
} as const;
