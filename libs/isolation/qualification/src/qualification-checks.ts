/** @file List the privacy checks whose results identify an eligible installation. */

/** Match each recorded receipt to its installation check in the collector's original order. */
export const checks = ['privateTurns', 'nativeRecall', 'requesterIsolation', 'sessionIsolation',
  'invalidation', 'unrelatedActivity', 'stopReconnect', 'replacementReload', 'persistence'];
/** Require both private Memory qualifications before using the saved result. */
export const qualifications = ['P4-14', 'P4-15'];
