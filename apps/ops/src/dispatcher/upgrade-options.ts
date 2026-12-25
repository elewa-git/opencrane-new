/** @file Name the subscription command and its two opt-in flags for the Ops CLI. */

/** Select an operator command without opening the dispatcher database. */
export const OperatorCommand = {
  /** Inspect or cancel one failed job. */
  Jobs: 'jobs',
  /** Preview or apply the expected subscription list. */
  UpgradeHandlers: 'upgrade-handlers',
} as const;

/** Ask Node to parse presence or absence without an extra flag value. */
const flag = 'boolean';

/** Require an explicit preview or confirmation that event writers have stopped. */
export const upgradeOptions = {
  /** Show the pending subscription changes while leaving the saved list in place. */
  'dry-run': { type: flag, default: false },
  /** Apply the upgrade only after the operator confirms that all writers have stopped. */
  'confirm-writers-stopped': { type: flag, default: false },
} as const;
