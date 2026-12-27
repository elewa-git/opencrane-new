/** @file Recover a provider change and report how far the content and permission readers got. */

import { z } from 'zod';

import { memberAuthorisation } from '@opencrane/authz/members';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import type { GroupOptions as ProviderReadOptions } from '@opencrane/people-groups/options';
import type { readProviders } from '@opencrane/projections-models-providers';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { providerChangeReceiptSchema } from '@opencrane/protocol-models-providers/registry';
import { ProviderStatus, unconfirmedProviderCheck } from '@opencrane/protocol-models-providers/settings';

import { providerSwitchOnChange } from '../../admission/providers/provider-switch-on.ts';
import { providerReceipt, providerHistory, providerPermission, providerStatus } from './providers.ts';

const text = z.string();
const outcomeSchema = providerChangeReceiptSchema.shape.outcome;
/** Preserve the submitted fields for the selected command's own schema to check. */
const commandBody = z.record(text, messageJsonSchema);

/** Recover a saved provider change with separate progress for permissions and displayed data. */
async function readChange(options: ProviderReadOptions, providerId: string,
  commandId: string, deadline: number, memberId: string)
{
  const current = await providerHistory(options.store, options.silo, providerId, deadline);
  /** Find the original provider change even when the caller lost the reply. */
  function matches(row: (typeof current.rows)[number])
  {
    return row.event.commandId === commandId;
  }
  /** Prefer the saved switch to managed calls if another change reused its command id. */
  async function findSavedChange()
  {
    const switched = await providerSwitchOnChange(
      options.store, options.silo, providerId, commandId, deadline);
    // Keep the original switch-on receipt when a later provider edit reuses its id.
    return switched ?? current.rows.find(matches);
  }
  const row = await findSavedChange();
  if (!row) {
    return { status: ProviderStatus.NotFound };
  }
  if (row.event.type === ProviderEventType.ManagedCallsEnabled) {
    await providerPermission(options.binding, memberId, current.rows);
  }
  const checkpoint = await options.db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', ['providers']);
  const appliedSequence = Number(checkpoint.rows[0]?.sequence ?? 0);
  const content = appliedSequence >= row.sequence ? 'current' : 'applying';
  let outcome: string | undefined;
  for (const item of current.rows) {
    const fact = commandBody.parse(item.event.data);
    if (fact['attemptId'] === commandId) {
      const result = fact['outcome'] ?? unconfirmedProviderCheck;
      outcome = outcomeSchema.parse(result);
    }
  }
  const position = row.sequence;
  /** Exclude keys saved after the check so they cannot inherit its result. */
  function isKeyAtAttempt(item: (typeof current.rows)[number])
  {
    return item.sequence <= position && item.event.type === ProviderEventType.KeySaved;
  }
  const keyAtAttempt = current.rows.findLast(isKeyAtAttempt);
  const valid = Boolean(keyAtAttempt && current.state?.saved?.changeId === keyAtAttempt.event.id);
  const auth = memberAuthorisation(options.binding);
  const created = current.rows[0];
  const applied = created ? await auth.applied(created.event.id) : false;
  const iam = applied ? 'current' : 'applying';
  return { ...providerReceipt(row), projection: { content, iam },
    currentRevision: current.state?.revision, verificationValid: valid, outcome };
}

/** Report readiness using the same rule as other provider checks. */
function providerRow(state: Awaited<ReturnType<typeof readProviders>>[number])
{
  return { ...state, status: providerStatus(state) };
}

export { commandBody, readChange, providerRow };
