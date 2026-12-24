/** @file Read model grants and usage together and refresh the edited row when the drawer closes. */

import { effect, signal, type Signal } from '@angular/core';
import type { z } from 'zod';

import { modelAccessResponseSchema } from '@opencrane/protocol-models-access';
import type { ModelAccessResponse } from '@opencrane/protocol-models-access/types';
import { ProviderBindingKind } from '@opencrane/protocol-models-chat-default/setup';
import {
  modelAssistantsSchema as assistantsSchema,
  modelBindingsSchema as bindingsSchema,
} from '@opencrane/protocol-models-providers/model-usage';
import {
  GrantProjection, ProviderKind, type ProviderRow, type TaskRouting,
} from '../requests/provider.types';
import { isGranted, taskNames } from './model-usage';
import { BindingState, Denial, type Assistant, type Binding, type Details } from './model-table.types';
import { GranteeKind } from '../../../access/grant.types';

/** Keep one table’s permissions and assistant checks together until its visit ends. */
export class ModelTableStore
{
  private readonly providers: Signal<ProviderRow[]>;
  private readonly registry: Signal<string[]>;
  private readonly routing: Signal<TaskRouting>;
  private readonly editorOpened: Signal<boolean>;
  private readonly lostAccess: (denial: Denial) => void;
  private readonly details = signal<Details>({ access: new Map<string, ModelAccessResponse>() });
  private request = new AbortController();
  private generation = 0;
  private lastOpenedModel = '';
  private wasEditorOpened = false;

  /** Refresh permissions after a model change or a return from the access editor. */
  constructor(
    providers: Signal<ProviderRow[]>,
    registry: Signal<string[]>,
    routing: Signal<TaskRouting>,
    editorOpened: Signal<boolean>,
    lostAccess: (denial: Denial) => void,
  )
  {
    this.providers = providers;
    this.registry = registry;
    this.routing = routing;
    this.editorOpened = editorOpened;
    this.lostAccess = lostAccess;
    effect(this.refreshForSnapshot.bind(this));
    effect(this.refreshAfterEditor.bind(this));
  }

  /** Use the latest providers and registry for each set of checks. */
  private refreshForSnapshot(): void
  {
    const providers = this.providers();
    const registry = this.registry();
    void this.load(providers, registry);
  }

  /** Recheck only the last edited model when its drawer closes. */
  private refreshAfterEditor(): void
  {
    const opened = this.editorOpened();
    if (this.wasEditorOpened && !opened && this.lastOpenedModel)
    {
      void this.refreshModel(this.lastOpenedModel);
    }
    this.wasEditorOpened = opened;
  }

  /** Stop outstanding checks and discard any late replies after leaving the table. */
  close(): void
  {
    this.request.abort();
    this.generation++;
  }

  /** Keep the registry order and omit models without an enabled OpenAI connection. */
  enabledModels(): string[]
  {
    const sources = enabledSources(this.providers(), this.registry());
    return sources.models;
  }

  /** Show every OpenAI connection that has this model enabled. */
  connectionNames(model: string): string
  {
    const names: string[] = [];
    for (const provider of this.providers()) {
      if (provider.provider === ProviderKind.openai && provider.enabledModels.includes(model))
      {
        names.push(`OpenAI · ${provider.name}`);
      }
    }
    return names.join(', ');
  }

  /** List the tasks that send work to this model. */
  taskWords(model: string): string
  {
    return taskNames(model, this.routing()) || 'No task route';
  }

  /** List the grants that are recorded as active for this model. */
  grantedRows(model: string): ModelAccessResponse['grants']
  {
    const access = this.details().access.get(model);
    if (!access)
      return [];
    return access.grants.filter(isGranted);
  }

  /** Distinguish an incomplete or outdated grant list from an empty audience. */
  audienceSummary(model: string): string
  {
    const access = this.details().access.get(model);
    if (!access)
      return 'Access not checked';
    if (access.projection.content !== GrantProjection.current)
      return 'Still updating';
    if (access.grants.length !== access.grantTotal)
    {
      return `Showing ${access.grants.length} of ${access.grantTotal}`;
    }
    return this.grantedRows(model).length ? '' : 'No audience';
  }

  /** Warn about missing assistant grants only after checking all relevant records. */
  warning(model: string): string | undefined | null
  {
    const details = this.details();
    const access = details.access.get(model);
    if (!access || !details.bindings || !details.assistants
      || access.projection.content !== GrantProjection.current
      || access.grants.length !== access.grantTotal
      || !allRelevantAssistantsChecked(model, details.bindings, details.assistants))
    {
      return undefined;
    }
    return missingAssistantNames(model, access.grants, details.bindings, details.assistants);
  }

  /** Recheck the selected row after the editor releases it. */
  rememberModel(model: string): void
  {
    this.lastOpenedModel = model;
  }

  /** Replace older checks and combine the latest model, assignment and assistant lists. */
  private async load(providers: ProviderRow[], registry: string[]): Promise<void>
  {
    this.request.abort();
    this.request = new AbortController();
    const generation = ++this.generation;
    const signal = this.request.signal;
    const { models, bindingProviders } = enabledSources(providers, registry);
    const accessReads: Promise<ModelAccessResponse | undefined>[] = [];
    for (const model of models) {
      accessReads.push(this.readAccess(model, signal, generation));
    }
    const bindingReads: Promise<Binding[] | undefined>[] = [];
    for (const provider of bindingProviders) {
      bindingReads.push(this.readBindings(provider, signal, generation));
    }
    const assistantRead = models.length ? this.readAssistants(signal, generation)
      : Promise.resolve(undefined);
    const [accessReplies, bindingReplies, assistants] = await Promise.all([
      Promise.all(accessReads), Promise.all(bindingReads), assistantRead,
    ]);
    if (signal.aborted || generation !== this.generation)
      return;
    const access = new Map<string, ModelAccessResponse>();
    for (const reply of accessReplies) {
      if (reply)
        access.set(reply.modelId, reply);
    }
    const bindings = completeBindings(bindingReplies);
    this.details.set({ access, bindings, assistants });
  }

  /** Keep other rows intact when replacing the grants for one model. */
  private async refreshModel(model: string): Promise<void>
  {
    const generation = this.generation;
    const access = await this.readAccess(model, this.request.signal, generation);
    if (!access || this.request.signal.aborted || generation !== this.generation)
      return;
    const previous = this.details();
    const updated = new Map(previous.access);
    updated.set(model, access);
    this.details.set({ ...previous, access: updated });
  }

  /** Accept a checked grant list only if it belongs to the requested model. */
  private async readAccess(model: string, signal: AbortSignal,
    generation: number): Promise<ModelAccessResponse | undefined>
  {
    const url = `/api/org/models/${encodeURIComponent(model)}/access`;
    const reply = await this.read(url, modelAccessResponseSchema, signal, generation);
    return reply?.modelId === model ? reply : undefined;
  }

  /** Read which assistants and defaults use one provider. */
  private async readBindings(provider: ProviderRow, signal: AbortSignal,
    generation: number): Promise<Binding[] | undefined>
  {
    const url = `/api/org/providers/${encodeURIComponent(provider.providerId)}/bindings`;
    const reply = await this.read(url, bindingsSchema, signal, generation);
    return reply?.rows;
  }

  /** Read the shared assistants whose names can appear in a warning. */
  private async readAssistants(signal: AbortSignal,
    generation: number): Promise<Assistant[] | undefined>
  {
    const reply = await this.read('/api/assistants', assistantsSchema, signal, generation);
    return reply?.rows;
  }

  /** Ignore stale replies and stop every check on a current access refusal. */
  private async read<T>(url: string, schema: z.ZodType<T>, signal: AbortSignal,
    generation: number): Promise<T | undefined>
  {
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
      if (signal.aborted || generation !== this.generation)
        return undefined;
      if (response.status === 401 || response.status === 403)
      {
        this.request.abort();
        this.generation++;
        this.details.set({ access: new Map<string, ModelAccessResponse>() });
        this.lostAccess(response.status === 401 ? Denial.Access : Denial.Forbidden);
        return undefined;
      }
      if (!response.ok)
        return undefined;
      const parsed = schema.safeParse(await response.json());
      if (signal.aborted || generation !== this.generation)
        return undefined;
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Name assistants using this model without a grant, honouring individual choices. */
function missingAssistantNames(model: string, grants: ModelAccessResponse['grants'],
  bindings: Binding[], assistants: Assistant[]): string | undefined | null
{
  const granted = new Set<string>();
  for (const row of grants) {
    if (row.granteeKind === GranteeKind.assistant && isGranted(row))
    {
      granted.add(row.granteeId);
    }
  }
  const defaults = bindings.filter(isActiveDefaultFor(model));
  const ownBindings = bindings.filter(isOwnBinding);
  const missingNames: string[] = [];
  for (const assistant of assistants) {
    const own = ownBindings.find(isForAssistant(assistant.assistantId));
    const usesModel = own ? own.state === BindingState.active && own.model === model
      : defaults.length > 0;
    if (!usesModel || granted.has(assistant.assistantId))
      continue;
    if (!assistant.name)
      return undefined;
    missingNames.push(assistant.name);
  }
  return missingNames.length ? missingNames.join(', ') : null;
}

/** Limit checks to registry models and OpenAI connections that enable them. */
function enabledSources(providers: ProviderRow[], registry: string[])
{
  const enabled = new Set<string>();
  const bindingProviders: ProviderRow[] = [];
  for (const provider of providers) {
    if (provider.provider !== ProviderKind.openai)
      continue;
    let enablesRegistryModel = false;
    for (const model of provider.enabledModels) {
      if (registry.includes(model))
        enablesRegistryModel = true;
    }
    if (!enablesRegistryModel)
      continue;
    bindingProviders.push(provider);
    for (const model of provider.enabledModels)
      enabled.add(model);
  }
  const models: string[] = [];
  for (const model of registry) {
    if (enabled.has(model))
      models.push(model);
  }
  return { models, bindingProviders };
}

/** Treat a missing reply as an incomplete check of model assignments. */
function completeBindings(replies: (Binding[] | undefined)[]): Binding[] | undefined
{
  const bindings: Binding[] = [];
  for (const reply of replies) {
    if (!reply)
      return undefined;
    bindings.push(...reply);
  }
  return bindings;
}

/** Select active organisation defaults for the model being checked. */
function isActiveDefaultFor(model: string): (binding: Binding) => boolean
{
  /** Require both a matching model and a default that is in use. */
  function matches(binding: Binding): boolean
  {
    return binding.kind === ProviderBindingKind.silo_default && binding.state === BindingState.active
      && binding.model === model;
  }
  return matches;
}

/** Distinguish a choice for one assistant from an organisation default. */
function isOwnBinding(binding: Binding): boolean
{
  return binding.kind === ProviderBindingKind.assistant;
}

/** Find the model choice that belongs to the selected assistant. */
function isForAssistant(assistantId: string): (binding: Binding) => boolean
{
  /** Compare the saved recipient with the assistant under review. */
  function matches(binding: Binding): boolean
  {
    return binding.dependantId === assistantId;
  }
  return matches;
}

/** Check whether the assistant has its own choice for this particular task. */
function hasOwnBinding(assistantId: string, task: string, bindings: Binding[]): boolean
{
  for (const binding of bindings) {
    if (binding.kind === ProviderBindingKind.assistant && binding.dependantId === assistantId
      && binding.task === task)
      return true;
  }
  return false;
}

/** Compare visible assistants with each saved count before claiming a complete check. */
function allRelevantAssistantsChecked(model: string, bindings: Binding[],
  assistants: Assistant[]): boolean
{
  for (const binding of bindings) {
    if (binding.state !== BindingState.active || binding.model !== model)
      continue;
    let checkedCount = 0;
    for (const assistant of assistants) {
      if (binding.kind === ProviderBindingKind.assistant)
      {
        if (assistant.assistantId === binding.dependantId)
          checkedCount++;
      }
      else if (!hasOwnBinding(assistant.assistantId, binding.task, bindings))
      {
        checkedCount++;
      }
    }
    // The server counts personal assistants too, but the names read only lists shared ones.
    if (checkedCount !== binding.assistantCount)
      return false;
  }
  return true;
}
