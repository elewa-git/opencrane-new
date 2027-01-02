/** @file Send Memory changes and check their receipts without repeating a write. */
import { memoryBusySchema } from '@opencrane/protocol-memory-receipts';
import type { z } from 'zod';
import {
  ChangeStatus,
  type ChangeResponse,
  type MemoryCommand,
  type MemoryRevision,
} from './memory-change.types';

/** Scope a status check to the original command even after the user changes their selection. */
export function changeUrl(scopeId: string, commandId: string): string
{
  return `/api/memory/${encodeURIComponent(scopeId)}/changes/${encodeURIComponent(commandId)}`;
}

/** Both correction and removal produce the revision immediately after the reviewed one. */
export function followsReview(review: MemoryRevision, receipt: MemoryRevision): boolean
{
  return receipt.scopeId === review.scopeId &&
    receipt.memoryId === review.memoryId &&
    receipt.revision === review.revision + 1;
}

/** Include the command only on a write. A status check is always a GET. */
function requestOptions(command?: MemoryCommand): RequestInit
{
  const options: RequestInit = { credentials: 'same-origin', cache: 'no-store' };
  if (command)
  {
    options.method = 'POST';
    options.headers = { 'content-type': 'application/json' };
    options.body = JSON.stringify(command);
  }
  return options;
}

/** A service outage gives no assurance that Server stopped before saving the change. */
async function busyResponse(response: Response): Promise<ChangeResponse<never>>
{
  const busy = memoryBusySchema.safeParse(await response.json());
  if (!busy.success)
    return { status: ChangeStatus.Unconfirmed };
  const seconds = Number(response.headers.get('retry-after'));
  const retryAfter = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  return { status: ChangeStatus.Busy, retryAfter };
}

/** Send once and expose only replies checked by the validator for this operation. */
export async function requestChange<Body>(
  url: string,
  validator: z.ZodType<Body>,
  command?: MemoryCommand,
): Promise<ChangeResponse<Body>>
{
  try
  {
    const options = requestOptions(command);
    const response = await fetch(url, options);
    if (response.status === 401 || response.status === 403 || response.status === 404)
      return { status: ChangeStatus.AccessLost };
    if (response.status === 409)
      return { status: ChangeStatus.Conflict };
    if (response.status === 422)
      return { status: ChangeStatus.Invalid };
    if (response.status === 503)
      return await busyResponse(response);
    if (response.status !== 200)
      return { status: ChangeStatus.Unconfirmed };

    const result = validator.safeParse(await response.json());
    if (!result.success)
      return { status: ChangeStatus.Unconfirmed };
    return { status: ChangeStatus.Checked, body: result.data };
  }
  catch (failure)
  {
    // JSON errors can include private fact text. Record the category only.
    const cause = failure instanceof Error ? failure.name : typeof failure;
    console.warn('Could not confirm the memory change', { cause });
    return { status: ChangeStatus.Unconfirmed };
  }
}
