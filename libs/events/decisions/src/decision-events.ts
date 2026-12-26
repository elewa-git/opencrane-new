/** @file Register the records that link a permission decision to a tool request. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { digestSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { toolDispatchStartedDataSchema } from '@opencrane/events-tools-calls/dispatch';

import {
  approvalRequired, DecisionEventType, DecisionOutcome, DecisionRoute,
} from './decision-event.ts';
import { decisionRecordedDataSchema } from './decision-recorded.ts';

const integer = z.int();

/** Link the local tools requested by a subscription response to the checked decision. */
export const personalToolRequestSchema = z.strictObject({
  requestId: z.uuid(),
  decisionId: recordIdSchema,
  callsDigest: digestSchema,
  callCount: integer.positive(),
});

/** Give replay the same contracts that the gateway uses when recording a decision. */
export const decisionEvents = [
  event('model.personal_tools_requested', 'decision',
    'A completed subscription response requested local tools before the next model step.',
    personalToolRequestSchema, {
      requestId: '00000000-0000-4000-8000-000000000001', decisionId: 'decision_1',
      callsDigest: '0'.repeat(64), callCount: 1,
    }),
  event(DecisionEventType.ToolDispatchStarted, 'decision',
    'The models process consumed a published tool permit before sending any bytes.',
    toolDispatchStartedDataSchema, {
      requestId: '00000000-0000-4000-8000-000000000001', serverId: 'mcp_1',
      connectionId: 'installed', generation: 1, recordDigest: '0'.repeat(64), reviewRevision: 1,
    }),
  event(DecisionEventType.Recorded, 'decision',
    'The gateway or budget turn admission decision was recorded before dispatch.',
    decisionRecordedDataSchema,
    {
      requestId: 'request_1',
      callId: 'call_1',
      requesterId: 'mem_1',
      assistantId: 'asst_1',
      route: DecisionRoute.Mcp,
      outcome: DecisionOutcome.Ask,
      reason: approvalRequired,
      contextDigest: '0'.repeat(64),
    }),
];
