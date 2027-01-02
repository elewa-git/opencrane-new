# Private HTTP input

## Public contract

Import from `@opencrane/models-decision-request`. No server, database,
environment variables or persistent state are required.

- `maxRequestBodyBytes` is 1,048,576 bytes. The [personal response reader](../chatgpt/link/src/responses.ts)
  uses the same upper bound.
- `readBody(req, allowEmpty = false)` reads the incoming stream once. Pass an
  untouched Node request. A string chunk or a body above the byte limit fails
  before decoding. Invalid UTF-8 also fails. A route may explicitly accept
  an empty body. Whitespace by itself still fails JSON validation.
- `readSignedBytes(req)` checks the same limit and JSON rules before returning
  the exact `Buffer`. It rejects a leading UTF-8 byte order mark, an empty
  request or extra data after the JSON. `readBody` still consumes a leading
  mark when returning text to existing routes.
- [The JSON reader](../../events/json/src/lossless-json.ts) checks the input
  before the function returns the original text. Signature verification,
  validation of command fields and access checks belong to the route.
- `requireConnectedClient(req, res)` throws if the request socket or response
  is already destroyed. The [model decision](../decisions/handler/src/model-decision.procedure-step.ts)
  calls it before placing a hold. This check grants no permission.

## Signed values

Use `signedValue` from `@opencrane/models-decision-request/signed-value` only
on a value from `JSON.parse`. Its [UnverifiedCommand](src/signed-value.types.ts)
type is available from `@opencrane/models-decision-request/types` for handlers
that have not yet checked the fields. It keeps object references, field order, arrays
and scalar values intact, including numeric overflow. It neither authenticates
the caller nor checks command fields. The [budget route](../decisions/handler/src/decision-internal.ts)
and [provider route](../providers/verification/src/provider-routes.ts) verify
the signature before validating the requested operation.

## Verification

Run `nice -n 10 npx vitest run libs/models/decision-request/test`.
The [test cases](test/README.md) use Node streams in memory without
starting a listener or contacting a provider.
