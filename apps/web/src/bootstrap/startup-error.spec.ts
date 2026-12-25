import { afterEach, expect, it, vi } from 'vitest';

import { _WatchStartup } from './startup-error';

/** Keep browser error reporting intact for other tests. */
function _restoreLogging(): void
{
  vi.restoreAllMocks();
}

afterEach(_restoreLogging);

/** A successful import needs no error handler output. */
async function _completeStartup(): Promise<void>
{
  const report = vi.spyOn(console, 'error');
  const startup = Promise.resolve({ ready: true });
  await _WatchStartup(startup);
  const reports = expect(report);
  reports.not.toHaveBeenCalled();
}

/** Preserve the stack when Angular rejects startup with an Error. */
async function _retainStartupError(): Promise<void>
{
  const report = vi.spyOn(console, 'error');
  report.mockReturnValue(undefined);
  const error = new Error('Loading failed');
  await _WatchStartup(Promise.reject(error));
  const reports = expect(report);
  reports.toHaveBeenCalledExactlyOnceWith(error);
}

/** Preserve a browser rejection as the cause if it has no stack of its own. */
async function _retainStartupCause(): Promise<void>
{
  const report = vi.spyOn(console, 'error');
  report.mockReturnValue(undefined);
  const reason = { status: 503 };
  const loadApplication = vi.fn<() => Promise<void>>();
  loadApplication.mockRejectedValue(reason);
  await _WatchStartup(loadApplication());
  const expected = new Error('Browser startup failed', { cause: reason });
  const reports = expect(report);
  reports.toHaveBeenCalledExactlyOnceWith(expected);
}

it('stays quiet after a successful browser start', _completeStartup);
it('reports the original startup error', _retainStartupError);
it('keeps the cause of a startup rejection', _retainStartupCause);
