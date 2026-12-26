# Personal account verification contract

## Entry point

Import `requestIdentity(toolName, gateway)` from
`@opencrane/agents-personal-verification/check`. Use the type-only names
`IdentityRequest` and `IdentityGateway` from
`@opencrane/agents-personal-verification/check.types`.

## Authority and ownership

Agent Gateway checks permission, the current publication and the reviewed,
read-only identity tool before invoking this code. It selects the account
and retains the credential, registered destination and reply checks.
The agent receives no URL, credential, headers, prompt or caller arguments.
It starts no listener, writes no events and has no network client.

## Request

Validate the exact name with
[`toolNameSchema`](../../../protocol/tools/requests/src/name.ts).
Accept short names without changing case or spelling. Refuse an invalid name
before calling Gateway. Each valid attempt invokes the supplied operation
once with `{ name: toolName, arguments: {} }`. Freeze both objects before
handing them to the operation. Do not reuse either object across attempts.

## Response and failure

The callback must identify the original request, confirm success and reject
a subject containing the private credential. The agent checks the returned
string against
[`connectionSubjectSchema`](../../../events/connections/main/src/accounts.ts).
Only that subject may resolve the promise. An invalid subject rejects the
attempt. Propagate callback failure to Gateway without retrying.

## Tests

[Verification cases](test/check.test.ts) inspect the complete request, attempt
count and object identity. They include a rejected first call, invalid and short
tool names and a malformed account reply. No deployment is required.
