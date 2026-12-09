import type { ChatRow } from '@opencrane/protocol';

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

export function failedTurnActivity(state: string, row: ChatRow) {
  // Use the derived outcome: an interrupted Stop report is not a failed reply.
  if (state !== 'failed' || row.data.reason === 'model_access_refused') {
    return undefined;
  }
  const failure = { id: row.id, label: 'Reply failed',
    detail: failureDetail(row.data.reason), failed: true, time: row.time };
  return failure;
}
