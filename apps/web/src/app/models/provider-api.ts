import { z } from 'zod';
import { providerChoiceRefusalSchema, type ProviderChoiceRefusal } from '@opencrane/protocol';

const id = z.string().min(1);
const factSchema = z.object({ changeId: id, time: z.string(), revision: z.number(),
  outcome: z.string(), attemptId: id.optional(), model: id.optional(),
  settledCents: z.number().int().optional() });
const providerSchema = z.object({ providerId: id, provider: z.enum(['openai', 'anthropic']),
  name: z.string(), revision: z.number().int(), position: z.number().int(),
  saved: factSchema.optional(), reachable: factSchema.optional(),
  modelAnswer: factSchema.optional(),
  enabledModels: z.array(id), status: z.string() });
const providersSchema = z.object({ rows: z.array(providerSchema), loadedAt: z.string(),
  access: z.object({ grantsAvailable: z.boolean(), reason: z.string() }) });
const registrySchema = z.object({
  priceTableId: id,
  models: z.array(z.object({ id, retired: z.boolean().optional() })),
  taskRouting: z.record(z.string(), z.object({ model: id, reason: z.string() })) });
const receiptSchema = z.object({ status: z.literal('appended'), providerId: id.optional(),
  revision: z.number().int().optional(), operation: z.string().optional(),
  sequence: z.number().int().optional(), changeId: id.optional(), clearKey: z.boolean().optional(),
  projection: z.object({ content: z.string(), iam: z.string() }).optional(),
  currentRevision: z.number().int().optional(), verificationValid: z.boolean().optional(),
  outcome: z.string().optional() });
const responseSchema = z.object({ rows: z.array(providerSchema) });

export type ProviderRow = z.infer<typeof providerSchema>;
export type ProviderReceipt = z.infer<typeof receiptSchema>;
export type TaskRouting = z.infer<typeof registrySchema>['taskRouting'];
type Registry = { models: string[]; taskRouting: TaskRouting; priceTableId: string };
export type ApiResult<T> = { kind: 'ok'; value: T } | { kind: 'access' | 'unpriced' }
  | { kind: 'forbidden'; reason?: ProviderChoiceRefusal }
  | { kind: 'invalid' | 'conflict' | 'not_found' } | { kind: 'failed'; status?: number };

/** Validate each provider reply before the page relies on its contents. */
export async function readJson<T>(
  url: string, schema: z.ZodType<T>, signal: AbortSignal,
): Promise<ApiResult<T>> {
  try {
    const headers = { accept: 'application/json' };
    const options = { headers, signal };
    const response = await fetch(url, options);
    const failure = await responseFailure(response);
    if (failure) {
      return failure;
    }
    const value: unknown = await response.json();
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      return { kind: 'failed' };
    }
    return { kind: 'ok', value: parsed.data };
  } catch {
    return { kind: 'failed' };
  }
}

/** Load the organisation’s connections and the model permissions available to this viewer. */
export function readProviders(signal: AbortSignal):
Promise<ApiResult<z.infer<typeof providersSchema>>> {
  return readJson('/api/org/providers', providersSchema, signal);
}

/** Refresh one connection after a change without disturbing unrelated rows. */
export async function readProvider(providerId: string, signal: AbortSignal):
Promise<ApiResult<ProviderRow>> {
  const url = `/api/org/providers/${encodeURIComponent(providerId)}`;
  const result = await readJson(url, responseSchema, signal);
  return singleProvider(result);
}

/** Treat a missing row as a failed lookup rather than a provider with no key. */
function singleProvider(result: ApiResult<z.infer<typeof responseSchema>>): ApiResult<ProviderRow> {
  if (result.kind !== 'ok') {
    return result;
  }
  const provider = result.value.rows[0];
  if (!provider) {
    return { kind: 'failed', status: 404 };
  }
  return { kind: 'ok', value: provider };
}

/** Read the organisation’s current model choices for provider setup. */
export async function readRegistry(signal: AbortSignal): Promise<ApiResult<Registry>> {
  const result = await readJson('/api/org/models', registrySchema, signal);
  return activeModelIds(result);
}

/** Keep routing and price details alongside selectable models and pass read failures through. */
function activeModelIds(result: ApiResult<z.infer<typeof registrySchema>>): ApiResult<Registry> {
  if (result.kind !== 'ok') {
    return result;
  }
  const active = result.value.models.filter(isActiveModel);
  const models = active.map(modelId);
  const value = { models, taskRouting: result.value.taskRouting,
    priceTableId: result.value.priceTableId };
  return { kind: 'ok', value };
}

/** Exclude retired models from new provider choices. */
function isActiveModel(model: { retired?: boolean | undefined }): boolean {
  return !model.retired;
}
/** Keep only the stable model identifier needed by the setup form. */
function modelId(model: { id: string }): string {
  return model.id;
}

/** Require a validated receipt before treating a provider change as confirmed. */
export async function sendProviderCommand(url: string, body: unknown, signal: AbortSignal):
Promise<ApiResult<ProviderReceipt>> {
  try {
    const headers = { 'content-type': 'application/json' };
    const requestBody = JSON.stringify(body);
    const options = { method: 'POST', headers, body: requestBody, signal };
    const response = await fetch(url, options);
    const failure = await responseFailure(response);
    if (failure) {
      return failure;
    }
    const value: unknown = await response.json();
    const parsed = receiptSchema.safeParse(value);
    if (!parsed.success) {
      return { kind: 'failed' };
    }
    return { kind: 'ok', value: parsed.data };
  } catch {
    return { kind: 'failed' };
  }
}

/** Distinguish missing pricing information from a refusal of the admin’s access. */
async function classifyForbidden(response: Response): Promise<ApiResult<never>> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'reason' in body) {
      if (body.reason === 'unknown_price') {
        return { kind: 'unpriced' };
      }
      const reason = providerChoiceRefusalSchema.safeParse(body.reason);
      if (reason.success) {
        return { kind: 'forbidden', reason: reason.data };
      }
    }
  } catch {
    return { kind: 'forbidden' };
  }
  return { kind: 'forbidden' };
}

/** Look up a provider change by its original command reference to avoid sending it again. */
export function readProviderChange(providerId: string, commandId: string, signal: AbortSignal):
Promise<ApiResult<ProviderReceipt>> {
  return readJson(`/api/org/providers/${encodeURIComponent(providerId)}/changes/`
    + encodeURIComponent(commandId), receiptSchema, signal);
}

/** Translate HTTP failures into the recovery actions the provider page can offer. */
async function responseFailure(response: Response): Promise<ApiResult<never> | undefined> {
  if (response.status === 401) {
    return { kind: 'access' };
  }
  if (response.status === 403) {
    return classifyForbidden(response);
  }
  if (response.status === 400) {
    return { kind: 'invalid' };
  }
  if (response.status === 409) {
    return { kind: 'conflict' };
  }
  if (response.status === 404) {
    return { kind: 'not_found' };
  }
  if (response.status !== 200) {
    return { kind: 'failed', status: response.status };
  }
  return undefined;
}
