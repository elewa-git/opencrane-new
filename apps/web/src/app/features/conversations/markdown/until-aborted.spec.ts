import { deferredReply } from '../../../../../test/support/deferred-reply';
import { untilAborted } from './until-aborted';

async function forwardFailure<Reason>(reason: Reason)
{
  const copy = vi.fn<() => Promise<void>>();
  copy.mockRejectedValue(reason);
  const failed = copy();
  const controller = new AbortController();
  const listener = vi.spyOn(controller.signal, 'removeEventListener');
  const result = untilAborted(failed, controller.signal);
  await expect(result).rejects.toBe(reason);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.calls[0]?.[0]).toBe('abort');
}

async function keepsErrorIdentity()
{
  await forwardFailure(new Error('Copy failed'));
}

async function keepsRejectionIdentity()
{
  await forwardFailure({ denied: true });
}

async function cancellationWinsImmediately()
{
  const controller = new AbortController();
  const copy = Promise.resolve('Private text');
  const result = untilAborted(copy, controller.signal);
  controller.abort();
  await expect(result).rejects.toThrow('Operation cancelled');
}

async function cancellationReleasesCaller()
{
  const controller = new AbortController();
  const copy = deferredReply();
  const result = untilAborted(copy.promise, controller.signal);
  controller.abort();
  await expect(result).rejects.toThrow('Operation cancelled');
  copy.release(new Response('Private text'));
  await expect(result).rejects.toThrow('Operation cancelled');
}

it('passes on the original browser error and detaches the abort listener', keepsErrorIdentity);
it('preserves a rejection object supplied by the caller', keepsRejectionIdentity);
it('allows an abort before the completion callback to win', cancellationWinsImmediately);
it('ignores the browser result after cancellation', cancellationReleasesCaller);
