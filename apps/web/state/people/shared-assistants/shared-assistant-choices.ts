/** @file Check every list for lost access before replacing shared assistant choices. */

import type { z } from 'zod';
import { classifyStatus, fetchGroup, fetchGroups } from '../groups/requests/groups-api';
import { GroupMethod, GroupReply, type Outcome } from '../groups/requests/groups.types';
import {
  assistantReply, modelReply, readFailure, ChoiceState, type AdminChoicesResult,
  type CheckedList, type ModelChoice,
} from './shared-assistant-admin.types';

/** Combine the owner group, payer choices, current assistants and active models. */
export async function readAdminChoices(
  groupId: string, signal: AbortSignal,
): Promise<AdminChoicesResult>
{
  try
  {
    const [groupReply, groupsReply, assistants, models] = await Promise.all([
      fetchGroup(groupId, signal),
      fetchGroups(signal),
      readChoices(signal, '/api/assistants', assistantReply),
      readChoices(signal, '/api/org/models', modelReply),
    ]);
    if (signal.aborted)
      return { kind: ChoiceState.Aborted };
    if (groupReply.kind === GroupReply.AccessChanged ||
      groupsReply.kind === GroupReply.AccessChanged ||
      assistants.kind === GroupReply.AccessChanged || models.kind === GroupReply.AccessChanged)
    {
      return { kind: ChoiceState.Access };
    }
    if (groupReply.kind !== GroupReply.Ok || groupsReply.kind !== GroupReply.Ok ||
      assistants.kind !== GroupReply.Ok || models.kind !== GroupReply.Ok)
    {
      return { kind: ChoiceState.Unavailable };
    }
    const activeModels = models.value.models.filter(modelIsActive);
    const activeModelIds = activeModels.map(modelId);
    return { kind: ChoiceState.Ready, value: { group: groupReply.value, groups: groupsReply.value,
      assistants: assistants.value.rows, models: activeModelIds } };
  }
  catch
  {
    if (signal.aborted)
      return { kind: ChoiceState.Aborted };
    return { kind: ChoiceState.Unavailable };
  }
}

/**
 * Reserve the failure status before accepting a list. A malformed row must not
 * hide an access refusal from one of the other reads in the same refresh.
 */
async function readChoices<T extends CheckedList>(
  signal: AbortSignal, url: string, schema: z.ZodType<T>,
): Promise<Outcome<T>>
{
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
  if (!response.ok)
    return { kind: classifyStatus(response.status, GroupMethod.Read) };
  const reply = readFailure.or(schema);
  const parsed = reply.safeParse(await response.json());
  if (!parsed.success)
    return { kind: GroupReply.Unavailable };
  if (parsed.data.httpStatus !== undefined)
    return { kind: classifyStatus(parsed.data.httpStatus, GroupMethod.Read) };
  return { kind: GroupReply.Ok, value: parsed.data };
}

/** Exclude retired models from the permission choices. */
function modelIsActive(model: ModelChoice): boolean
{
  return !model.retired;
}
/** Keep the identifier used to match a model with its group permission. */
function modelId(model: ModelChoice): string
{
  return model.id;
}
