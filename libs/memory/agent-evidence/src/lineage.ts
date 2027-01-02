/** @file Recheck the turn and the facts an assistant used before changing Memory. */
import { z } from 'zod';

import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { memoryContextEvent } from '@opencrane/events-memory-context';
import { correctTool, forgetTool } from '@opencrane/events-memory-catalogue';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { eventOnly, RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';

import { checkEvidence } from './evidence.ts';
import type {
  AgentChangeAdmission, ConfirmRights, Evidence, Input, Reference, RememberLineageAccess,
} from './admission.types.ts';

const millisecondsPerSecond = 1_000;
const turnData = z.object({ turnId: z.string() });

/** Check access before and after reading changes to the turn. */
function confirmAgentLineage(options: MemoryOptions, context: MemoryContext,
  admission: AgentChangeAdmission, dependencies: Reference[], target: Reference)
{
  const { evidence, confirmRights, deadline } = admission;
  checkEvidence(context, evidence, dependencies, target);
  const confirmChanges = confirmLineageChanges(options, context, evidence, confirmRights, deadline);
  /** Confirm rights again after checking for later changes to this turn. */
  async function confirm()
  {
    await confirmRights();
    await confirmChanges();
  }
  return confirm;
}

/** Keep the first access check and verify the revisions behind this new fact. */
export function confirmRememberLineage(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, dependencies: Reference[], access: RememberLineageAccess)
{
  checkEvidence(context, evidence, dependencies);
  // Keep the call's earlier access check. Confirm all rights after reading later chat changes.
  return confirmLineageChanges(options, context, evidence, access.confirmRights, access.deadline);
}

/** Watch for conversation closure and changes to this turn since it loaded its input. */
function confirmLineageChanges(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, confirmRights: ConfirmRights, deadline: number)
{
  /** Refuse stale or withdrawn input even if the original grant was valid. */
  async function confirm()
  {
    // Read only changes since the saved evidence, including participation-stream closure.
    const rows = options.store.readStream(`conversation-${context.conversation}`,
      evidence.chat.sequence + 1, deadline, true);
    for await (const row of rows) {
      const event = row.event;
      const relevant = event.type === memoryContextEvent.type ||
        event.type === ComputerReportType.TurnCompleted || event.type === ComputerReportType.TurnFailed;
      if (event.silo !== options.silo || event.type === ConversationEventType.Closed) {
        throw new MemoryRefused();
      }
      if (relevant) {
        const data = turnData.parse(event.data);
        if (data.turnId === context.turn) {
          throw new MemoryRefused();
        }
      }
    }
    // Recheck access because grants can change while the conversation tail is read.
    await confirmRights();
    if (Date.now() >= context.exp * millisecondsPerSecond || performance.now() >= deadline) {
      throw new MemoryRefused();
    }
  }
  return confirm;
}

/** Check the proof and target before allowing a correction or deletion. */
export async function checkAgentChange(options: MemoryOptions, secret: string,
  context: MemoryContext, admission: AgentChangeAdmission, input: Input)
{
  if (!input)
    return;
  if (input.operation !== correctTool.name && input.operation !== forgetTool.name)
    return;

  const { evidence, deadline, preparedRows } = admission;
  const target = { scopeId: input.scopeId, memoryId: input.memoryId,
    revision: input.expectedRevision };
  const loaded = evidence.chat.memoryContext?.references ?? [];
  const dependencies = input.operation === correctTool.name ? input.dependsOn : loaded;
  const proved = [...dependencies, target];
  const claim = { inputGeneration: evidence.inputGeneration, target };
  checkRecallProof(secret, context, input.recallProof, proved, claim);
  const confirmLineage = confirmAgentLineage(options, context, admission, dependencies, target);
  if (!preparedRows) {
    throw new MemoryRefused();
  }
  const rows = [...preparedRows];
  const from = (rows.at(-1)?.sequence ?? 0) + 1;
  // Read only later changes. Initial scope history belongs to preparation.
  for await (const row of options.store.readStream(`scope-${input.scopeId}`, from, deadline)) {
    if (row.event.silo !== options.silo) {
      throw new MemoryRefused();
    }
    rows.push(row);
  }
  /** Refuse a replacement or deletion when a supporting revision is no longer current. */
  function requireReferences()
  {
    const references = memoryReferences(rows, options.silo, target.scopeId, eventOnly);
    for (const reference of proved) {
      if (references.current(reference) !== RevisionStatus.Current) {
        throw new MemoryRefused();
      }
    }
  }
  requireReferences();
  /** Verify the revisions again after the last asynchronous access check. */
  async function confirm()
  {
    await confirmLineage();
    requireReferences();
  }
  return { rows, confirm, input };
}
