/** @file Choose the computer, model and correction policy that the nightly work would use. */
import { computerSummary } from '@opencrane/auth-computers/summary';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { MaintenanceReason } from '@opencrane/events-memory-records';
import { memoryPolicyServerId, MemoryTool } from '@opencrane/events-memory-recall/server';
import { maintenanceBudgetTask } from '@opencrane/events-budgets/roots';
import { computerStream, computerReady } from '@opencrane/events-computers/lifecycle';
import { ProviderBindingState } from '@opencrane/events-models-providers/choices';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { decisionProvider } from '@opencrane/models-providers-policy';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { modelForTask } from '@opencrane/models-routing';
import { isActiveModel } from '@opencrane/models-pricing';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import { readToolPolicy } from '@opencrane/tools-review/choices';

import { MaintenanceRootRefused } from './maintenance-refusal.logic.ts';
import type { Binding } from './models/nightly-access.model.ts';
import { readyComputer } from './nightly-records.schema.ts';

/** Limit each read of saved access or provider history before the short final check. */
export const accessReadMs = 10_000;

/** Use a ready computer only while nobody has taken control of it. */
export async function computerChoice(options: MemoryOptions, assistantId: string)
{
  const deadline = performance.now() + accessReadMs;
  /** Keep the position so the final check can detect a change of computer. */
  function takeComputer(summary: ReturnType<typeof computerSummary.empty>, sequence: number)
  {
    return { lifecycle: summary.lifecycle, control: summary.control, sequence };
  }
  const computer = await readStreamSummary(options.store, options.silo,
    `${computerStream}-${assistantId}`, computerSummary, deadline, takeComputer);
  const ready = readyComputer.safeParse(computer.lifecycle?.event.data);
  if (computer.lifecycle?.event.type !== computerReady || computer.control ||
      !ready.success || ready.data.assistantId !== assistantId) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  return { ...ready.data, sequence: computer.sequence };
}

/** Verify the maintenance model, price and credential before committing an allowance. */
export async function selectedProvider(
  options: MemoryOptions,
  binding: Binding,
  secrets: ProviderSecrets | undefined,
)
{
  const selected = await providerTurnAdmission(options.store, options.silo,
    binding.assistantId, performance.now() + accessReadMs);
  const choice = selected.choice;
  const model = modelForTask(maintenanceBudgetTask);
  if (!selected.enabled || selected.draining || !choice ||
      choice.state !== ProviderBindingState.Active) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  if (!isActiveModel(choice.model)) {
    throw new MaintenanceRootRefused(MaintenanceReason.PriceUnavailable);
  }
  if (choice.model !== model) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  let provider: Awaited<ReturnType<typeof decisionProvider>>;
  const providerSubject = `provider-${choice.providerId}`;
  const providerPosition = await options.store.head(providerSubject,
    performance.now() + accessReadMs);
  try {
    provider = await decisionProvider(options.store, options.silo,
      choice, performance.now() + accessReadMs, providerPosition);
    await provider.credential(secrets, performance.now() + accessReadMs);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable, failure);
  }
  return { choice, model, provider, providerSubject, providerPosition };
}

/** Require a published policy that still permits free corrections. */
export async function correctionPolicy(options: MemoryOptions)
{
  const policySubject = `mcp-${memoryPolicyServerId}`;
  const policyPosition = await options.store.head(policySubject,
    performance.now() + accessReadMs);
  let policy: Awaited<ReturnType<typeof readToolPolicy>>;
  try {
    policy = await readToolPolicy(options.store, options.silo, memoryPolicyServerId,
      performance.now() + accessReadMs);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  /** Reject paid or unreviewed corrections even when other tools are allowed. */
  function allowsCorrection(tool: typeof policy.tools[number])
  {
    return tool.name === MemoryTool.Correct && tool.reviewed && tool.mode === ToolMode.Allow &&
      tool.costCents === 0;
  }
  if (!policy.published || !policy.tools.some(allowsCorrection)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
  return { policySubject, policyPosition };
}
