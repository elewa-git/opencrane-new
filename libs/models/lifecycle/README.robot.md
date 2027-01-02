# Ordered shutdown

## Caller contract

Import `closeServices` from `@opencrane/models-lifecycle/shutdown`.
Supply an ordered list of functions taking no arguments. Each returns
`void` or `Promise<void>`. Bind any method that uses its receiver.
The caller must prevent duplicate shutdown requests if a resource cannot
close twice. There is no background task, timeout or retry.

## Failure contract

Each function runs once per call. A thrown error or a rejected promise
does not skip later steps. A non-error failure is retained as the cause
of an Error. If several steps fail, `AggregateError.errors` contains the
errors in call order. Report failures through the caller's private logger.

## Verification

[Shutdown tests](test/shutdown.test.ts) check synchronous and asynchronous
failures. [Gateway tests](../../../apps/agent-gateway/test/discovery/README.md)
exercise the listener and installation agent together.
