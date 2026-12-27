# Welcome confirmation and recovery

## Delivery

Use `HandlerQueue.CompleteWelcome` from `@opencrane/events/handlers` to register
`complete-welcome` for `onboarding.welcome_answer_recorded`. Use the registered name
for both job and receipt queries so retries find the original queue. Read the
personal history within ten seconds before starting the two-second access check.
The command id depends on the silo, member and answer. A repeat delivery of
the same answer can recover the original completion.

## Restart

Run `recoverWelcomeCompletion` before starting queue workers. Read up to one
fixed event position in batches of 256. Match the original job and delivery
receipt before restoring missing work. A job with different data fails recovery.
Projection replay must never enqueue work. The [restart cases](../../../../../apps/ops/test/onboarding/welcome-recovery.test.ts)
need NATS and a disposable PostgreSQL database.
