# Tool credential release

## Public imports

| Import | Use |
| --- | --- |
| `@opencrane/tools-credentials-release` | Read release evidence, confirm a receipt and watch access |
| `@opencrane/tools-credentials-release/types` | Describe the live checks and prepared evidence |
| `@opencrane/tools-credentials-release/refusal` | Stop with the shared safe refusal |

The [dependency rules](../../../../.dependency-cruiser.cjs) allow only the
[credential broker](../broker/README.robot.md) and the tests to import this package.

## Saved decision

`credentialReleaseEvidence` uses `requireLifetime` and `requireDecision` from
[decision.ts](src/decision.ts), which has no public export. Supply the original event
at position one and at most one matching start of dispatch. Check the
[Models writer](../../../events/envelope/README.robot.md#metadata) on that first event.
The [start ID](../../../events/tools/calls/README.robot.md) belongs to the request.
The release must match the saved MCP decision, including the request, permit, assistant, member,
conversation, turn, server and tool. A company release must use the approval
recorded on that decision. Check the lifetime again before sending.

## Selected account

It then uses `requireSelection` and `requireProfile` from [account.ts](src/account.ts). Check the recorded choice
against the server control position and the selected profile revision. For a
renewed OAuth account, supply the revision checked during renewal. Bind the
endpoint, account and scopes to the saved activation. A legacy profile can be
checked for an audit without making it eligible for delivery.

## Failure and use

A failed comparison throws `Release unavailable`. Keep the caller’s access
failure separate. These comparisons never query storage, issue permission,
record a release or retrieve a secret. Use the
[credential broker](../broker/src/credential-broker.ts) for
delivery after the final access check.

## Release audit confirmation (P3-8 PR 5a; Part of #49)

`confirmCredentialRelease` has no route. Only the credential broker imports it.
This is the audit-only part of row 5. It accepts a trusted authenticated requester,
saved decision id, strict normal-call binding and trusted `prepareAccess` function.
The function must prepare current dispatch authority after saved evidence loads and
return the original short deadline plus repeatable final checks. Those checks own
requester/assistant rights, active computer/turn/thread, tool policy, approval and
budget hard stops. The [credential broker](../broker/src/credential-broker.ts) uses this
operation to recover a receipt. For a send it claims a fresh receipt through
`confirmPreparedCredentialRelease` and checks access again before delivery.

The saved decision must include the identical `release` binding.
[Tool decisions](../../../models/decisions/handler/src/tool-decision.procedure-step.ts) supply it for approved personal calls.
Legacy decisions and release records without that binding cannot confirm.
The helper checks the owner’s assistant consent, exact selected personal profile,
generation, owner, installation,
profile/selection/policy positions, endpoint and account/scope fingerprints. Legacy
bearer profiles without checked identity evidence remain saved_unverified. Their synthetic audit tests do not qualify
account identity or make credentialed tools available. This audit-only helper does not
authorise live forwarding. Company OAuth remains later work.

History loads before the live check. Invalid input, mismatched requester or owner, and
failed history wait for the single permission decision, so removed members and callers
without the required role retain their
`MemberAccessRefused`. The same refusal survives an append failure, including a later
dependency error. Other failures return only `Release unavailable`, without a cause.
One conditional append uses the original decision
id with `:release`, on `credential-<requestId>`. Existing correlation.request links the
decision; correlation.approval preserves approval identity. An ambiguous append returns
only the fixed error. A later call with `action: recover` only reads the original record;
missing or uncertain evidence never causes another append. Exact recovery checks
current positions, access and expiry again. The receipt has only status,
eventId and sequence. It is audit evidence, never a lease or permission to send.

The audit helper reads no custody and starts no network, reaction or spending work.
The broker reads the credential from custody after the audit. Tests use NATS,
OpenFGA and PostgreSQL fixtures. The [personal dispatch test](../../../../apps/server/test/conversations/turns/tools/personal-key-dispatch.test.ts)
checks a single send and refusal on replay. The [HTTPS tests](../../../../tests/integration/models/mcp/test/mcp-personal-deadline.test.ts)
move the local clock or UTC forward during certificate verification. A late request must
leave the HTTPS peer with no HTTP headers or body. A consumed permit cannot authorise
another attempt. Disconnecting while the socket waits for its pinned address cancels
the pending send. A reply can still arrive after the handshake deadline if the request
was sent in time. Check the saved result against the request id and the exact start
event for a successful call and for a lost reply. Neither the saved decision nor the
response may contain the credential. A fresh installation still needs its own live qualification.

Dependency-error checks distinguish `Release unavailable` from `MemberAccessRefused`.
After a history outage, a new attempt checks permission again and saves one exact audit.
Append recovery stays read-only.
The [decision request checks](../../../../docs/process/evidence/p3-8-pr5a-decision-path.md)
record the repeated comparison with main and the retained access-refusal checks.
