/** @file Name the checked target and the membership inventory used to explain tool access. */
import type { memberInventory } from '@opencrane/people/inventory';
import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';

/** Keep the person, assistant and tool together when checking what the viewer may see. */
export type ExplanationTarget = Pick<ToolAccessExplanation, 'requesterId' | 'assistantId' | 'toolName'>;

/** Use the exact inventory read for this member, including any unavailable sections. */
export type Inventory = Awaited<ReturnType<typeof memberInventory>>;
