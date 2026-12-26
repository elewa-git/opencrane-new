# Hosted startup contracts

## Read the registration

`@opencrane/tools-credentials-startup/registration` exports
`startupRegistrationSchema` and `startupContractRejection`.
Check the [credential contract](../../../events/tools/credentials/README.robot.md#hosted-installation)
against the saved locator. A per-call credential needs no startup decision.
A lasting credential, environment delivery or a raw bearer token returns
`lasting_startup_secret_required`. A malformed declaration or a startup
contract whose digest differs from the locator returns
`startup_contract_unverified`.

## Record a refusal

Only the [installation worker](../../../../apps/agent-gateway/src/discovery/install-worker.ts)
imports `reviewHostedRegistration` from `@opencrane/tools-credentials-startup/review`.
When installation details are present and no credential contract was supplied,
leave the tool pending its image checks. Keep this case distinct from a malformed
contract. If the registration needs no refusal, append nothing.

For a refusal append `mcp.server_rejected` on `mcp-<serverId>`, using the original
registration sequence as the expected position. A conflict leaves the newer event
in place. Fail the review if the append is unavailable. The caller owns the
event store connection and the worker lifetime.

## Verify the callers

The [installation suite](../../../../apps/server/test/tools/catalogue/installation/startup-mcp.test.ts)
checks saved refusals and repeat discovery. The [dependency tests](../../../../scripts/dependency-graph.test.mjs)
reject any second writer, including a caller in this package.
