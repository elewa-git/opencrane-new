/** @file Send provider requests and check each response before a setup or chat store uses it. */

import type { z } from 'zod';

import {
  providerChangeReceiptSchema as receiptSchema,
  providerDetailsSchema as responseSchema,
  providerListSchema as providersSchema,
  providerRegistrySchema as registrySchema,
} from '@opencrane/protocol-models-providers/registry';
import {
  providerForbiddenReason,
  providerForbiddenSchema,
} from '@opencrane/protocol-models-providers/refusals';

import {
  ProviderResult, type ApiResult, type ProviderFailure, type ProviderReceipt, type Registry, type RegistryModel,
} from './provider-api.types';
import type { ProviderCommand } from './provider-command.types';
import type { ProviderRow } from './provider.types';

/** Send the reviewed fields only for a change, never when looking up its outcome. */
function requestOptions(signal: AbortSignal, body?: ProviderCommand): RequestInit
{
  if (body === undefined)
    return { headers: { accept: 'application/json' }, signal };
  const headers = { 'content-type': 'application/json' };
  return { method: 'POST', headers, body: JSON.stringify(body), signal };
}

/** Check HTTP failures before reading a success body. Never repeat a lost command. */
async function providerRequest<T>(
  url: string, schema: z.ZodType<T>, signal: AbortSignal, body?: ProviderCommand,
): Promise<ApiResult<T>>
{
  try
  {
    const options = requestOptions(signal, body);
    const response = await fetch(url, options);
    const failure = await responseFailure(response);
    if (failure)
      return failure;
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success)
      return { kind: ProviderResult.Failed };
    return { kind: ProviderResult.Ok, value: parsed.data };
  }
  catch
  {
    return { kind: ProviderResult.Failed };
  }
}

/** Validate each provider reply before the page relies on its contents. */
export function readJson<T>(
  url: string, schema: z.ZodType<T>, signal: AbortSignal,
): Promise<ApiResult<T>>
{
  return providerRequest(url, schema, signal);
}

/** Load the organisation’s connections and the model permissions available to this viewer. */
export function readProviders(signal: AbortSignal):
Promise<ApiResult<z.infer<typeof providersSchema>>>
{
  return readJson('/api/org/providers', providersSchema, signal);
}

/** Refresh one connection after a change without disturbing unrelated rows. */
export async function readProvider(providerId: string, signal: AbortSignal):
Promise<ApiResult<ProviderRow>>
{
  const url = `/api/org/providers/${encodeURIComponent(providerId)}`;
  const result = await readJson(url, responseSchema, signal);
  return singleProvider(result);
}

/** Treat a missing row as a failed lookup rather than a provider with no key. */
function singleProvider(result: ApiResult<z.infer<typeof responseSchema>>): ApiResult<ProviderRow>
{
  if (result.kind !== ProviderResult.Ok)
  {
    return result;
  }
  const provider = result.value.rows[0];
  if (!provider)
  {
    return { kind: ProviderResult.Failed, status: 404 };
  }
  return { kind: ProviderResult.Ok, value: provider };
}

/** Read the organisation’s current model choices for provider setup. */
export async function readRegistry(signal: AbortSignal): Promise<ApiResult<Registry>>
{
  const result = await readJson('/api/org/models', registrySchema, signal);
  return activeModelIds(result);
}

/** Keep routing and price details alongside selectable models and pass read failures through. */
function activeModelIds(result: ApiResult<z.infer<typeof registrySchema>>): ApiResult<Registry>
{
  if (result.kind !== ProviderResult.Ok)
  {
    return result;
  }
  const active = result.value.models.filter(isActiveModel);
  const models = active.map(modelId);
  const value = { models, taskRouting: result.value.taskRouting,
    priceTableId: result.value.priceTableId };
  return { kind: ProviderResult.Ok, value };
}

/** Exclude retired models from new provider choices. */
function isActiveModel(model: RegistryModel): boolean
{
  return !model.retired;
}
/** Keep only the stable model identifier needed by the setup form. */
function modelId(model: RegistryModel): string
{
  return model.id;
}

/** Require a validated receipt before treating a provider change as confirmed. */
export function sendProviderCommand(
  url: string, body: ProviderCommand, signal: AbortSignal,
): Promise<ApiResult<ProviderReceipt>>
{
  return providerRequest(url, receiptSchema, signal, body);
}

/** Preserve an HTTP refusal even when the reply cannot explain its cause. */
async function classifyForbidden(response: Response): Promise<ProviderFailure>
{
  try
  {
    const parsed = providerForbiddenSchema.safeParse(await response.json());
    if (!parsed.success)
      return { kind: ProviderResult.Forbidden };
    const reason = parsed.data.reason;
    if (reason === providerForbiddenReason.UnknownPrice)
      return { kind: ProviderResult.Unpriced };
    return { kind: ProviderResult.Forbidden, reason };
  }
  catch
  {
    return { kind: ProviderResult.Forbidden };
  }
}

/** Look up a provider change by its original command reference to avoid sending it again. */
export function readProviderChange(providerId: string, commandId: string, signal: AbortSignal):
Promise<ApiResult<ProviderReceipt>>
{
  return readJson(`/api/org/providers/${encodeURIComponent(providerId)}/changes/`
    + encodeURIComponent(commandId), receiptSchema, signal);
}

/** Translate HTTP failures into the recovery actions the provider page can offer. */
async function responseFailure(response: Response): Promise<ProviderFailure | undefined>
{
  if (response.status === 401)
  {
    return { kind: ProviderResult.Access };
  }
  if (response.status === 403)
  {
    return classifyForbidden(response);
  }
  if (response.status === 400)
  {
    return { kind: ProviderResult.Invalid };
  }
  if (response.status === 409)
  {
    return { kind: ProviderResult.Conflict };
  }
  if (response.status === 404)
  {
    return { kind: ProviderResult.NotFound };
  }
  if (response.status !== 200)
  {
    return { kind: ProviderResult.Failed, status: response.status };
  }
  return undefined;
}

/** Keep an uncertain command for status checks. Access loss clears the whole visit. */
export function mayForgetSetupCommand(kind: ProviderFailure['kind']): boolean
{
  return kind !== ProviderResult.Failed && kind !== ProviderResult.Access;
}
