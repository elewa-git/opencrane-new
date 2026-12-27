# Tool credential release

## Saved decision

Import `requireLifetime` and `requireDecision` from
`@opencrane/tools-credentials-release/decision`. Supply the original event
at position one and at most one matching start of dispatch. Check the
[Models writer](../../../events/envelope/README.robot.md#metadata) on that first event.
The [start ID](../../../events/tools/calls/README.robot.md) belongs to the request.
The release must match the saved MCP decision, including the request, permit, assistant, member,
conversation, turn, server and tool. A company release must use the approval
recorded on that decision. Check the lifetime again before sending.

## Selected account

Import `requireSelection` and `requireProfile` from
`@opencrane/tools-credentials-release/account`. Check the recorded choice
against the server control position and the selected profile revision. For a
renewed OAuth account, supply the revision checked during renewal. Bind the
endpoint, account and scopes to the saved activation. A legacy profile can be
checked for an audit without making it eligible for delivery.

## Failure and use

A failed comparison throws `Release unavailable`. Keep the caller’s access
failure separate. These functions never query storage, issue permission,
record a release or retrieve a secret. Use the
[credential broker](../../../models/main/src/credential-broker.ts) for
delivery after the final access check.
