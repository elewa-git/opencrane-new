/** @file Name the Memory stages and outcomes that the services may record in a log. */

/** Identify a Memory operation without recording its arguments. */
export const MemoryOperation = {
  /** Confirm that this turn still has access to a signed call. */
  SignedAccess: 'signed_access_check',
  /** Check all facts that supplied the assistant’s proposed change. */
  LoadedDependencies: 'loaded_dependencies',
  /** Confirm which earlier facts support the change. */
  LineageConfirmation: 'lineage_confirmation',
  /** Send a new fact to the command handler. */
  SaveFact: 'save_command',
  /** Read earlier attempts to save this command. */
  CommandHistory: 'command_history',
  /** Run the command while holding the write lock. */
  WriteLock: 'write_lock',
  /** Wait for an earlier write to finish. */
  LockWait: 'lock_wait',
  /** Append a change to its event stream. */
  Append: 'append',
  /** Choose the initial facts for a private turn. */
  InitialPrepare: 'initial_prepare',
  /** Record which revisions the turn received. */
  InitialLoad: 'initial_load',
  /** Confirm permission and hand the private text to the recipient. */
  InitialRelease: 'initial_release',
  /** Check that the same turn can still use the facts. */
  InitialConfirmation: 'initial_confirmation',
  /** Read grants before preparing private input. */
  InitialPermissions: 'initial_permissions',
  /** Load the facts required to check an authorised tool request. */
  ToolPreparation: 'tool_preparation',
} as const;

/** Accept only known operation labels in a duration measurement. */
export type MemoryOperation = typeof MemoryOperation[keyof typeof MemoryOperation];

/** Group history checks without revealing which member or stream was read. */
export const MemoryStep = {
  /** Read the reviewed list of tools. */
  CatalogueHistory: 'catalogue_history',
  /** Read the rules governing this tool. */
  PolicyHistory: 'policy_history',
  /** Find the saved changes to a permission. */
  GrantHistory: 'grant_history',
  /** Read a collection of saved facts. */
  ScopeHistory: 'scope_history',
  /** Check ownership and other sources of permission. */
  AccessHistory: 'access_history',
  /** Confirm that the revisions supplied to the turn remain usable. */
  LoadedConfirmation: 'loaded_confirmation',
} as const;

/** Give every preparation check one of the shared timing labels. */
export type MemoryStep = typeof MemoryStep[keyof typeof MemoryStep];

/** Distinguish a completed operation from one that threw an error. */
export const MemoryOutcome = {
  /** The caller received the original return value. */
  Complete: 'complete',
  /** The caller received the original failure. */
  Refused: 'refused',
} as const;

/** Restrict the measured outcome to these two values. */
export type MemoryOutcome = typeof MemoryOutcome[keyof typeof MemoryOutcome];

/** Identify the part of a private turn that failed before the assistant could start. */
export const InitialStage = {
  /** Check rights before selecting the initial facts. */
  Prepare: 'prepare',
  /** Save the record of loaded revisions. */
  Load: 'load',
  /** Confirm access immediately before sending text. */
  Release: 'release',
  /** Supply credentials for the private turn. */
  Credentials: 'credentials',
} as const;

/** Name the initial stage where a request was refused. */
export type InitialStage = typeof InitialStage[keyof typeof InitialStage];

/** Distinguish the two authorised requests for a Memory tool. */
export const ToolStage = {
  /** Read the state needed by the tool. */
  Prepare: 'prepare',
  /** Perform the approved tool operation. */
  Execute: 'execute',
} as const;

/** Name the tool request that failed. */
export type ToolStage = typeof ToolStage[keyof typeof ToolStage];
