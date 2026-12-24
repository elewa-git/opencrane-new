/** @file Explain an interrupted reply without disclosing private provider details. */

import type { ChatRow } from '@opencrane/protocol';

/** Label a reply when the saved turn has failed. */
export const failedReply = 'Reply failed';
/** Explain that a model error prevented a complete answer. */
export const incompleteReply = 'Reply incomplete';

/** Explain the failure without displaying private provider details. */
function failureDetail(reason: string | undefined): string {
  if (reason === 'computer_lost') {
    return 'Computer was lost';
  }
  if (reason === 'restricted_tool_refused') {
    return 'Tool access refused';
  }
  if (reason === 'model_output_limit') {
    return 'The model reached its response length limit before it could finish. '
      + 'Ask for a smaller reply.';
  }
  return 'Run interrupted';
}

/** Describe an incomplete reply without claiming the provider rejected the request. */
export function failedTurnActivity(state: string, row: ChatRow) {
  // Use the derived outcome: an interrupted Stop report is not a failed reply.
  if (state !== 'failed' || row.data.reason === 'model_access_refused') {
    return undefined;
  }
  const label = row.data.reason === 'model_error' ? incompleteReply : failedReply;
  const failure = { id: row.id, label,
    detail: failureDetail(row.data.reason), failed: true, time: row.time };
  return failure;
}
