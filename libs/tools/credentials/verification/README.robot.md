# Private personal key check

## Roles

Use a dedicated CA for the installation. Give each role only its own leaf key
and certificate. [The loader](src/tls.ts) reads `GATEWAY_KEY_CHECK_CA_FILE`,
`GATEWAY_KEY_CHECK_CERT_FILE` and `GATEWAY_KEY_CHECK_KEY_FILE`.
Require TLS 1.3 and certificate verification. Server reads `GATEWAY_KEY_CHECK_URL`
as a loopback HTTPS origin with an explicit port. It omits the client if that
setting is absent or `PILOT_RESTORE_READ_ONLY` is `true`.

## Single exchange

[The client](src/client.ts) sends one POST to `/personal-keys/verify`.
Use [checkRequest](src/check.ts) for `silo`, `memberId`, `serverId`, `connectionId`,
the positive saved stream `sequence` and `material`. The member's
[API schema](../../../protocol/tools/personal/src/personal-connections.ts) sets the key limits.
Gateway removes the candidate before asking Approver. Both services apply
`keyCheckReference` to the remaining fields. Accept just `silo`, `memberId`,
`serverId`, `connectionId` and `sequence`. Reject unexpected fields before
looking up a grant. Never record the body, authorisation material or a parser's
raw diagnostics.
Only accept HTTP 200 and a strict JSON object with a single `subject` matching
the [account rules](../../../events/connections/main/src/accounts.ts). Refuse a
credential echo before returning the identifier. Use a 15-second timeout and
do not follow redirects or retry.

In a package, [Gateway's separate approval exchange](../approval/README.robot.md)
checks the saved reference without forwarding the candidate or destination.
If the connection fails, discard the pending review. The
[launcher](../../../../infra/dev-stack/private-approval.ts) selects a local
check only for development and Compose stacks.

## Checks

[Contract examples](test/check.test.ts) cover invalid key values, unsolicited
tool settings, unsafe addresses, extra reply fields and configuration failures.
