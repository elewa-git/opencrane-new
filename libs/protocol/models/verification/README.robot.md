# Paid model test contract

## Administrator request

Import `CheckAction`, `ReviewedCommand` and `VerificationCommand` from
`@opencrane/protocol-models-verification/command.types`. Preserve the command ID
and revision on retry. Only `test` requires a model, a price table and explicit consent.
The `reachability` check reads the model list. Choosing `skip` records the decision
without making a call.

Import `providerVerificationSchema` from `@opencrane/protocol-models-verification/request`.
Validate the complete request including the provider ID after authenticating a private
command. Never replace the original signed input with a parsed object before that check.

## Fixed verification request

Import `testBody` from `@opencrane/protocol-models-verification`.
Only the selected model varies. Keep the request fields in their original order.
The prompt is `Reply with OK.` with a limit of 16 output tokens, no streaming
or storage and the default service tier. Admission checks the exact serialised
body against this contract before a paid send.

## Admission and timing

Import `verificationAgentId` and `providerCheckTimeoutMs` from the same module.
Identify the agent as `provider-verification` on the reservation. The agent
waits up to 15 seconds for a gateway reply. A timeout does not prove the
provider declined the call. Leave settlement to the
[verification handler](../../../models/main/src/admission/providers/provider-verification.ts).

## Verification

Run the [agent tests](../../../agents/verification/test/agent.test.ts) to compare
the exact request with an independent example without using a provider account.
