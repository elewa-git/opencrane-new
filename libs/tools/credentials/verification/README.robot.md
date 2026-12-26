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
[API schema](../../../protocol/main/src/personal-connections.ts) sets the key limits.
Gateway removes the candidate before asking Approver. Both services apply
`keyCheckReference` to the remaining fields. Accept just `silo`, `memberId`,
`serverId`, `connectionId` and `sequence`. Reject unexpected fields before
looking up a grant. Never record the body, authorisation material or a parser's
raw diagnostics.
Only accept HTTP 200 and a strict JSON object with a single `subject` matching
the [account rules](../../../events/connections/main/src/accounts.ts). Refuse a
credential echo before returning the identifier. Use a 15-second timeout and
do not follow redirects or retry.

## Reference approval between separate services

The [private approval channel](src/approval.ts) is exercised by the
[exchange tests](../../../../apps/approver/test/approval-exchange.test.ts).
The current production launcher uses an in-process check. Submission certificates
are never accepted for this exchange. Require TLS 1.3, a dedicated installation
CA, both role certificates and a fresh connection. Reject resumed TLS sessions.

Send one JSON array per line in UTF-8. Permit at most 2,048 bytes including
the newline. Each nonce is a fresh UUIDv4. The four arrays, in order, carry

1. Gateway's nonce, silo, member ID, server ID, connection ID and positive saved sequence.
2. The same nonce, Approver's challenge and the [review digest](../../../models/main/src/README.robot.md#verified-personal-bearer-keys).
3. Only Approver's challenge, after Gateway resolves the saved address.
4. Both nonces, in their original order, after the final grant check.

Do not send the key, address, headers, grant history or a transferable permit.
Drop malformed, repeated and out-of-order input without a diagnostic reply.
Allow at most 15 seconds for the exchange and two seconds for the final
confirmation including transit and the outgoing HTTPS handshake. Gateway
loads `expiresAt` from the saved review and stops an unsent request if the
review expires first. No service may resume, reconnect or retry
an interrupted exchange. A fresh request must obtain a new review.

## Checks

[Contract examples](test/check.test.ts) cover invalid key values, unsolicited
tool settings, unsafe addresses, extra reply fields and configuration failures.
