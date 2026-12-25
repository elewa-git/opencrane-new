import { expect, vi } from 'vitest';
import { deferredReply } from '../deferred-reply';

/** Leave the page before the priced reply and check that a second click never sends it again. */
export async function expectSinglePaidCheck(
  providerId: string,
  submit: () => Promise<void>,
  consent: () => { providerId: string } | undefined,
  destroy: () => void,
  lateReply: Response,
): Promise<void>
{
  const reply = deferredReply();
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockReturnValue(reply.promise);
  vi.stubGlobal('fetch', fetcher);
  expect(consent()?.providerId).toBe(providerId);
  const first = submit();
  const second = submit();
  const signal = fetcher.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  expect(consent()).toBeUndefined();
  destroy();
  expect(signal?.aborted).toBe(true);
  reply.release(lateReply);
  await first;
  await second;
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/org/providers/' + providerId + '/verify');
  expect(fetcher.mock.calls[0]?.[1]?.method).toBe('POST');
}
