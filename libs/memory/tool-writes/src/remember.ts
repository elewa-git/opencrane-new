/** @file Save an assistant’s fact and check access again before returning the receipt. */
import type { RememberReply } from './tool-receipts.types.ts';
import type { MemoryContext } from '@opencrane/memory/tool-context';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import type { RememberAdmission, RememberInput } from '@opencrane/memory-agent-evidence/admission.types';
import { confirmRememberLineage } from '@opencrane/memory-agent-evidence/lineage';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { remember } from '@opencrane/memory-changes/commands';
import { measureMemoryOperation } from '@opencrane/memory/operations';

/** Withhold the saved receipt if the requester lost access during the append. */
export async function rememberToolResult(options: MemoryOptions, secret: string,
  context: MemoryContext, admission: RememberAdmission, input: RememberInput): Promise<RememberReply>
{
  const { evidence, rights, deadline, readiness, memory, rows } = admission;
  const writeAuthority = rights.writeAuthority!;
  if (input.sources.length > 0) {
    throw new Error('Agent source refused');
  }
  checkRecallProof(secret, context, input.recallProof, input.dependsOn,
    evidence.inputGeneration);
  // Recheck Stop and computer changes as well as the original access positions.
  const access = { confirmRights: rights.confirm, deadline };
  const confirmLineage = confirmRememberLineage(options, context, evidence, input.dependsOn, access);
  /** Apply the original deadline and access checks to a loaded fact. */
  async function confirmAccess() {
    await writeAuthority();
  }
  const fresh = Object.assign(confirmAccess, writeAuthority);
  /** Recheck the facts the computer already received at the start of the turn. */
  async function confirmMemory() {
    await memory!.confirm(fresh);
  }
  /** Check the private keys around the last access and turn checks. */
  async function confirm() {
    readiness?.confirm();
    if (memory) {
      await measureMemoryOperation('loaded_dependencies', confirmMemory);
    }
    // Finish reference reads before the full turn, computer and access confirmation.
    await measureMemoryOperation('lineage_confirmation', confirmLineage);
    readiness?.confirm();
  }
  const agent = { deadline: writeAuthority.deadline,
    conversation: context.conversation, turn: context.turn,
    requestId: context.requestId, confirm, checkAccess: rights.confirm,
    ...(rows ? { scopeRows: rows } : {}) };
  const { operation: _operation, scopeId: _scopeId, recallProof: _proof, ...command } = input;
  /** Use the same command and receipt as an ordinary save with the agent’s access checks. */
  async function saveRemember() {
    return remember(options, context.requester, rights.scope, command, agent);
  }
  const receipt = await measureMemoryOperation('save_command', saveRemember);
  await confirm();
  return { content: [], structuredContent: receipt };
}
