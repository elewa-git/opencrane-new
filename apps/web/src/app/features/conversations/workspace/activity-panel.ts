import type { ToolActivityRecord, Turn } from '../../../../../state/conversations/chat-state.types';

/** Match an expanded activity within the selected conversation. */
export function activityExpanded(openId: string, conversationId: string, activityId: string) {
  return openId === `${conversationId}:${activityId}`;
}

/** Toggle a single activity without reusing its id across conversations. */
export function nextExpandedActivity(openId: string, conversationId: string,
  activityId: string): string {
  const selectedId = `${conversationId}:${activityId}`;
  if (openId === selectedId) return '';
  return selectedId;
}

/** Collect the tool activity from each turn for the side panel. */
export function turnTools(turn: Turn): ToolActivityRecord[] {
  return turn.tools;
}
