/** @file Match a gateway budget reply to the signed change before showing it to an administrator. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { stateSchema } from '@opencrane/budgets-replay/snapshot';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import {
  budgetSummarySchema, spendingChoiceRefusalSchema, type budgetCommandSchema,
} from '@opencrane/protocol-models-budgets';
import { BudgetChoiceRefusal, CeilingStop } from '@opencrane/protocol-models-budgets/choices';

type Command = z.infer<typeof budgetCommandSchema>;

const text = z.string();
const id = text.min(1);
const number = z.int();
const stop = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal(CeilingStop.NotRecorded) }),
  z.strictObject({ status: z.literal(CeilingStop.Stopping), stopId: id }),
]);
const evidence = {
  commandId: id,
  eventId: id,
  sequence: number.positive(),
  time: z.iso.datetime({ offset: true }),
  stop,
};
const [organisation, group, assistant] = budgetCeilingSetDataSchema.options;
const receipt = z.discriminatedUnion('scope', [
  organisation.extend(evidence),
  group.extend(evidence),
  assistant.extend(evidence),
]);

// The writer also reports daily limits and any work affected by earlier stops.
const summary = budgetSummarySchema.shape;
const ceiling = summary.ceilings.element.extend({ dailyCeilingCents: summary.dailyCeilingCents });
const budget = budgetSummarySchema.extend({
  ceilings: z.array(ceiling),
  stops: stateSchema.shape.stops.removeDefault(),
  stoppedWork: stateSchema.shape.stoppedWork.removeDefault(),
});
const saved = z.object({ status: z.literal(AppendStatus.Appended), receipt, budget });
const conflict = z.object({ status: z.literal(AppendStatus.Conflict), budget });
const refusal = z.object({ status: z.literal(BudgetChoiceRefusal.Refused) });
const refusalCodes = new Set([400, 403, 503]);
const unavailable = 'Could not confirm the spending limit';

/** A malformed private reply is a service failure. Do not blame the submitted command. */
async function readReply<Reply extends z.ZodType>(response: Response, schema: Reply)
{
  const checked = z.safeParse(schema, await response.json());
  if (!checked.success)
    throw new Error(unavailable, { cause: checked.error });
  return checked.data;
}

/** Compare the saved event to the signed limit. A retry may carry a newer budget summary. */
async function confirmChange(response: Response, command: Command, memberId: string)
{
  const result = await readReply(response, saved);
  const { commandId, expectedSequence, ...fields } = command;
  const { eventId, time, sequence, stop, ...original } = result.receipt;
  const expected = { ...fields, commandId, setBy: memberId };
  if (!isDeepStrictEqual(original, expected))
    throw new Error(unavailable);
  if (stop.status === CeilingStop.Stopping && stop.stopId !== eventId)
    throw new Error(unavailable);
  return result;
}

/** Return a checked receipt, a revision conflict or the public refusal for this HTTP status. */
export async function budgetReply(response: Response, command: Command, memberId: string)
{
  if (response.status === 200)
    return confirmChange(response, command, memberId);
  if (response.status === 409)
    return readReply(response, conflict);
  if (response.status === 422)
    return readReply(response, spendingChoiceRefusalSchema);
  if (refusalCodes.has(response.status))
    return readReply(response, refusal);
  throw new Error(unavailable);
}
