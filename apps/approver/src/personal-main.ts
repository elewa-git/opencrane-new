/** @file Run personal key approval independently of the Gateway and the Budget writer. */

import { memberAuthorisation } from '@opencrane/authz/members';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { createLogger } from '@opencrane/observability';
import { checkTimeoutMs } from '@opencrane/tools-credentials-verification/check';

import { startPersonalApproval } from './approval.ts';
import { personalKeyApproval } from './personal-key.ts';
import { personalCredentials } from './personal/credentials.ts';
import { personalSettings } from './personal/settings.ts';

const logger = createLogger('personal-approval');
const terminate = 'SIGTERM';
const interrupt = 'SIGINT';
const readinessReceipt = 'personal-approval-readiness';
const unavailable = 'unavailable';

/** Require live reads from both stores before accepting a Gateway certificate. */
async function serve(requested: Promise<void>)
{
  const settings = personalSettings(process.env);
  const credentials = await personalCredentials(settings);
  const events = await connectEventStore(settings.nats);
  try {
    const deadline = events.store.clock.now() + checkTimeoutMs;
    await events.store.head(undefined, deadline);
    // An absent receipt is expected. Only the availability of the bound model matters.
    const authorisation = memberAuthorisation(settings.binding);
    const check = await authorisation.checkApplied(readinessReceipt);
    if (check.status === unavailable)
      throw check.error;
    const review = personalKeyApproval(events.store, settings.binding);
    const listener = await startPersonalApproval(
      settings.port, credentials, review, settings.target?.address,
    );
    try {
      const details = { personalApprovalPort: listener.port };
      logger.info(details, 'Personal approval listening');
      await requested;
    } finally {
      await listener.close();
    }
  } finally {
    await events.close();
  }
}

/** Drain once, including a signal received while the dependencies are starting. */
async function run()
{
  const requested = Promise.withResolvers<void>();

  /** Wake the listener owner without interrupting its cleanup. */
  function stop()
  {
    requested.resolve();
  }

  process.on(terminate, stop);
  process.on(interrupt, stop);
  try {
    await serve(requested.promise);
  } finally {
    process.off(terminate, stop);
    process.off(interrupt, stop);
  }
}

try {
  await run();
} catch (failure) {
  // Do not put certificate contents, URLs or configuration values in the process log.
  const errorName = failure instanceof Error ? failure.name : Error.name;
  const details = { errorName };
  logger.error(details, 'Personal approval stopped after a failure');
  process.exitCode = 1;
}
