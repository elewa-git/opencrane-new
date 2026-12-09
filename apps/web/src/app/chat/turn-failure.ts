import type { ChatRow } from '@opencrane/protocol';
import type { ToolActivityRecord, Turn } from './chat-state.ts';

function failureDetail(reason: string | undefined): string {
  if (reason === 'computer_lost') return 'Computer was lost';
  if (reason === 'restricted_tool_refused') return 'Tool access refused';
  if (reason === 'model_output_limit') {
    return 'The model reached its response length limit before it could finish. '
      + 'Ask for a smaller reply.';
  }
  return 'Run interrupted';
}


export function addTurnFailure(turn: Turn, row: ChatRow): void {
  // Use the derived outcome: an interrupted Stop report is not a failed reply.
  if (turn.state !== 'failed' || row.data.reason === 'model_access_refused') return;
  const failure: ToolActivityRecord = { id: row.id, label: 'Reply failed',
    detail: failureDetail(row.data.reason), failed: true, time: row.time };
  turn.tools.push(failure);
}
