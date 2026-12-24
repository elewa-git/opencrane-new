import type { ToolAccessExplanation } from '@opencrane/protocol';

/** Keep the person, assistant and tool together when checking what the viewer may see. */
export type ExplanationTarget = Pick<ToolAccessExplanation, 'requesterId' | 'assistantId' | 'toolName'>;
