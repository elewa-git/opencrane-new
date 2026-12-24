import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { agentOutputLostDataSchema, agentPrivateExitedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { event } from '@opencrane/events-definitions';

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
