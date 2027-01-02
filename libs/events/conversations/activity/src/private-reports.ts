/** @file Describe what happened to a private reply when an agent exited or lost output. */
import {
  agentOutputLostDataSchema,
  agentPrivateExitedDataSchema,
} from '@opencrane/events-conversations-turns/lifecycle';
import { event } from '@opencrane/events-definitions';

import { ComputerReportType } from '@opencrane/events-conversations-reports';

/** Register the two reports a Computer may send when a private turn ends or loses text. */
export const privateReportEvents = [
  event(
    ComputerReportType.OutputLost,
    'conversation',
    'Part of a private reply was lost when the computer restarted before the server stored it',
    agentOutputLostDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1' },
  ),
  event(
    ComputerReportType.PrivateExited,
    'conversation',
    'The computer confirmed that the private process for a turn exited.',
    agentPrivateExitedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1' },
  ),
];
