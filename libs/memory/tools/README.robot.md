# Signed Memory requests and private replies

## Signed tool requests

`memoryContextClaims` checks the fields of an already decoded payload. The Server
fixture uses it to inspect a successful request. It does not authenticate the
caller or grant access. Keep signature and request checks in `verifyMemoryContext`.

[The verifier](src/tool-context.ts) exports `verifyMemoryContext` through
`@opencrane/memory-tools/tool-context`. The [Server handler](../../../apps/server/src/memory/mcp.ts)
passes the token, configured issuer and public keys, and the parsed request.
Import the trusted `MemoryIssuer` settings from
[`@opencrane/memory-tools/issuer.types`](src/issuer.types.ts).
Use the local key set, ES256 and audience `memory-mcp`. Require both issue
and expiry times. Apply the [operation lifetime](../../events/memory/catalogue/src/memory-recall.ts)
and check the expiry again in milliseconds.

Compare the body digest, method or operation, scope, thread and call id before
using the returned `MemoryContext`. Models still checks the live turn and rights.
Keep the same `MemoryToolRefused` class in Server, Models and Changes so callers
recognise a refusal without reading the underlying error text.

The [contract tests](../../../tests/integration/models/memory/test/memory-context.test.ts) exercise
the Models parser and this verifier together. The [gateway tests](../../../apps/server/test/memory/mcp/README.md)
also check that a signed pass cannot be reused.

## Private tool replies

Import `MemoryToolRefusal` and the type `MemoryToolReply<Result>` from
`@opencrane/memory-tools/tool-reply`. Use the same refusal names for writes, checks in
Models and private logs. Only the configuration refusal includes its reason in
the response from Decisions.
Return a single result in `structuredContent`. Keep the `content` array empty
so the reply contains no second copy of the private text.

## Imports

Import `MemoryContext`, `ThreadIdentity` and `MemoryDispatch` from
`@opencrane/memory-tools/tool-context.types`. Each type uses the fields
checked by `memoryContextClaims`.

The [Computer input](../../../apps/computer/src/turns/input/turn-input.ts)
uses only the `ThreadIdentity` type. Keep this package in the Computer’s
development dependencies. It needs no code from the verifier at runtime.
The [Models checks](../../models/decisions/memory/src/memory-context.ts) share this
request type with [Recall](../recall/README.robot.md) and
[Tool writes](../tool-writes/README.robot.md).

## Tests

Run `nice -n 10 npm run typecheck -w @opencrane/memory-tools` and
`nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/memory/test/memory-context.test.ts`.
The tests check the issuer’s key, signing algorithm, expiry within the
current second, body size and refusal codes. For real calls, use the
[Server test services](../../../apps/server/README.robot.md#test-dependencies)
and run the [Memory tool tests](../../../apps/server/test/memory/mcp/README.md).
