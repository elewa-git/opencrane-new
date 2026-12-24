/** @file Limit a tool explanation request to the three identifiers the route has checked. */
import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';

/** Keep the person, assistant and tool together when checking what the viewer may see. */
export type ExplanationTarget = Pick<ToolAccessExplanation, 'requesterId' | 'assistantId' | 'toolName'>;
