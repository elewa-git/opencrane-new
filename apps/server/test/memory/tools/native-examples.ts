/** @file Pin independent examples of the native Memory catalogue and private turn checks. */

/** Identify the exact Memory tool and review a private turn is allowed to use. */
export const NativeTool = {
  /** Replace a remembered fact at its original revision. */
  Correct: 'correct',
  /** Withdraw a remembered fact. */
  Forget: 'forget',
  /** Save a new fact for this requester. */
  Remember: 'remember',
  /** Read saved facts from permitted scopes. */
  Recall: 'recall',
  /** Address an individual’s own Memory. */
  Person: 'person',
  /** Address facts shared with a group. */
  Group: 'group',
  /** Identify the assistant’s private notes. */
  Notes: 'assistant_notes',
  /** Check a grant given to the assistant. */
  Assistant: 'assistant',
  /** Make an approved tool available without a new prompt. */
  Allow: 'allow',
  /** Require an additional approval. */
  Ask: 'ask',
  /** Do not make a call available. */
  Blocked: 'block',
  /** Run without any external account. */
  NoAccount: 'none',
  /** Use an account belonging to one person. */
  Personal: 'personal',
  /** Use a company account. */
  Company: 'company',
  /** Observe the binding while the catalogue is loading. */
  Catalogue: 'catalogue',
  /** Observe the binding during the permission check. */
  Access: 'access',
  /** Disable Memory for an ordinary turn. */
  MemoryFree: 'memory_free',
  /** Save a member preference. */
  Preference: 'preference',
  /** Change the advertised input or description. */
  Definition: 'definition',
  /** Change the review applied to the advertised tool. */
  Policy: 'policy',
  /** Remove the identity of the advertised server. */
  ServerInfo: 'serverInfo',
  /** Drop the recorded reviewer decision. */
  Unreviewed: 'unreviewed',
  /** Add a charge to a free built-in call. */
  Cost: 'cost',
  /** Leave out the charge declaration. */
  MissingCost: 'missing-cost',
  /** Change the tool revision named by the review. */
  Revision: 'revision',
  /** Use the reviewed description of a read-only call. */
  Description: 'Read saved facts',
  /** Identify the evidence checked for private Memory. */
  Qualification: 'qualification',
  /** Match the host used to run the evidence checks. */
  Environment: 'environment',
  /** Compare the source revision used for the checks. */
  Source: 'source',
  /** Compare the selected Computer image. */
  Image: 'image',
  /** Bind the request to the generation of private input. */
  InputGeneration: 'input generation',
  /** Match the selected Computer generation. */
  Generation: 'generation',
  /** Change the member who requested this turn. */
  Requester: 'requester',
  /** Change the fact collection available to this turn. */
  Collection: 'scope',
  /** Close the original turn before offering tools. */
  Completed: 'completed',
} as const;

/** Keep the advertised tool input independent of the parser being tested. */
export const SchemaExample = {
  /** Require named properties. */
  Object: 'object',
  /** Accept a list of values. */
  Array: 'array',
  /** Require a whole-number revision. */
  Integer: 'integer',
  /** Require text input. */
  String: 'string',
  /** Represent a yes or no choice. */
  Boolean: 'boolean',
  /** Allow an absent expiry date. */
  Null: 'null',
} as const;

/** Exercise missing, failed or outdated evidence for this exact installation. */
export const QualificationChange = {
  /** Remove the installation evidence. */
  Missing: 'missing evidence',
  /** Fail a required check. */
  Failed: 'failed evidence',
  /** Select another Computer image. */
  Image: 'another image',
  /** Change the tested source revision. */
  Source: 'another source',
  /** Move away from the qualified host. */
  Host: 'another host',
  /** Omit the runtime identity. */
  Runtime: 'missing runtime',
  /** Omit the qualification receipt. */
  Qualification: 'missing qualification',
  /** Reject an unsuccessful qualification. */
  Unsuccessful: 'failed result',
  /** Present evidence for an unrelated image. */
  OtherImage: 'wrong image',
  /** Present evidence for an unrelated revision. */
  OtherSource: 'wrong source',
  /** Use an incomplete source revision. */
  ShortSource: 'short source',
  /** Supply a tag without an image digest. */
  TaggedImage: 'unbound image tag',
  /** Omit the host identifier. */
  NoHost: 'empty environment',
  /** Supply the wrong host identifier. */
  OtherHost: 'wrong environment',
  /** Omit the results of the required checks. */
  NoChecks: 'empty checks',
  /** Supply evidence that excludes native calls. */
  ToolFree: 'tool-free proof',
  /** Name a check outside the supported list. */
  Unexpected: 'unknown check',
} as const;

/** Change one part of the grant, registered caller or recorded Computer turn. */
export const TurnChange = {
  /** Remove the private caller registration. */
  NoRegistration: 'no registration',
  /** Omit the caller identifier. */
  NoCaller: 'no caller',
  /** Supply the caller for a different turn. */
  OtherCaller: 'another turn caller',
  /** Withhold the active grant. */
  NoGrant: 'no grant',
  /** Present a grant for a different member. */
  RequesterGrant: 'another requester grant',
  /** Use another turn’s permission. */
  TurnGrant: 'another turn grant',
  /** Change both the requester and the Memory scope. */
  RequesterCollection: 'changed requester and scope',
  /** Substitute a member, scope and grant together. */
  BoundCollection: 'changed requester scope and grant',
  /** Replace the assistant. */
  Assistant: 'changed assistant',
  /** Move the selected scope into a different silo. */
  SiloCollection: 'changed silo and scope',
  /** Remove the recorded Computer start. */
  NoTurn: 'no recorded turn',
  /** End the turn before the offer. */
  Closed: 'closed turn',
  /** Use an ordinary turn without Memory. */
  Ordinary: 'ordinary turn',
  /** Share the turn with another participant. */
  Shared: 'shared turn',
  /** Replace the trusted source of the start record. */
  Untrusted: 'untrusted turn',
  /** Use a grant issued for a different conversation. */
  Conversation: 'another conversation grant',
  /** Replace the authorised thread. */
  Thread: 'another thread grant',
  /** Replace the authorised Computer. */
  Computer: 'another computer grant',
  /** Change the authorised Computer generation. */
  Generation: 'another generation grant',
  /** Change the authorised input generation. */
  InputGeneration: 'another input generation grant',
  /** Advance past the grant deadline. */
  Expired: 'expired grant',
  /** Close the original registered caller. */
  ClosedCaller: 'closed caller',
  /** Replace the original registered caller. */
  Replacement: 'replaced caller',
  /** Switch back to ordinary execution. */
  Execution: 'ordinary execution',
} as const;
