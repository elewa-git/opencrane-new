# Tool credential contracts

## Hosted installation

Import `@opencrane/events-tools-credentials/startup` to read a saved registration.
[Startup requirements](src/startup-credentials.ts) describe the requested delivery
method. Tools compares the image digest with the registration before approval.

Hosted registration data accepts an optional `credentialContract` declaration.
`hostedCredentialContractSchema` keeps supported and unsupported requirements
readable for refusal. `startupCredentialContractSchema` and its separate
`StartupCredentialContract` type accept only short-lived startup material:
renewable startup capabilities (at most 30 seconds, using a memory provider),
or OAuth access material (at most 600 seconds, renewed in memory or replaced by
restart). Both require memory IPC, enforced expiry and binding, five SHA-256 digests
and an opaque `evidence:` reference. Per-call leases are excluded. No token value,
refresh token or client secret fits either strict contract. These shapes permit
review only. Tools checks image binding. The operator must verify the evidence.
Legacy events still parse, but do not gain hosted execution.

## Release for one request

Import `@opencrane/events-tools-credentials/release` to check a call.
The [request reference](../../fields/README.robot.md#request-references) has the same
format in earlier and current records.
`toolCredentialReleaseSchema` binds a personal release to the request, permit,
connection, selected account, tool, computer, turn, policy and lease.
`companyCredentialReleaseSchema` requires a company owner and adds the routine,
occurrence, paying group, approval, revisions and destination.
`credentialReleaseSchema` accepts either current shape.

The [audit registry](../../audit/src/audit-events.ts) also accepts
`legacyCredentialReleaseSchema` for replay. The six earlier fields cannot
authorise a call. The [broker](../../../tools/credentials/broker/src/credential-broker.ts)
still checks current access. Only references, revisions and digests belong
in the release record.

## Caller types

Use type-only imports from `@opencrane/events-tools-credentials/types`.
[The declarations](src/credentials.types.ts) derive the personal, company and combined
release types from the three checked schemas. `StartupCredentialContract` describes
the short-lived contract accepted for further review.

## Stored values

Import [the named choices](src/credential-values.ts) through
`@opencrane/events-tools-credentials/values`. The recorded word `unknown` means a
tool could not specify one requirement. It remains readable for refusal.
The startup contract accepts only a short-lived, renewable credential delivered
in memory. The two startup refusal reasons remain distinct during replay.

A release for one tool call lasts at most `maximumReleaseLifetimeMs` (30,000 ms).
The personal permit follows the same limit. The broker refuses an expired release,
even if the permit still has time left.

## Verification

[Independent declarations](test/startup.test.ts) pin both lifetime limits and renewal methods.
The [registry tests](../../../../tests/events/tools/test/credential-release.test.ts) omit each required
field, reject raw credentials and distinguish legacy records from current releases.
The [worker tests](../../../../apps/server/test/tools/catalogue/installation/startup-mcp.test.ts) exercise startup
refusals and subsequent discovery. Run the commands in the [package guide](README.md).
