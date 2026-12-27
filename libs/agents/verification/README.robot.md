# Provider verification agent contract

## Calling the agent

Import `sendProviderTest` from `@opencrane/agents-verification/agent`.
Supply the installed gateway URL, priced model identifier, signed permission,
base64url command and reservation identifier. Never take the URL from a browser.
The caller must obtain consent, check the current connection revision and reserve
against the default paying group before invoking the agent.

## Gateway request

Send POST to `/providers/openai/test`. The [fixed body](../../protocol/models/verification/src/verification.ts)
asks for OK, permits 16 output tokens and disables streaming and storage.
Headers carry `x-provider-token`, `x-provider-command` and `x-provider-reservation`.
The caller receives the gateway response unchanged. The agent makes no second
request on a redirect, timeout or failed connection.

## Verification and recovery

[Local tests](test/agent.test.ts) capture the exact request and reject missing inputs.
[Provider admission](../../models/providers/verification/src/provider-check-admission.procedure.ts)
checks the signed command, request, current permission, unused attempt and
matching reservation. [Server tests](../../../apps/server/test/models/providers/verification/charges.test.ts)
check the upstream send count, settlement and redaction of internal headers.
[Recovery](../../../tests/integration/models/recovery/test/hold-recovery.test.ts) checks expired holds.
