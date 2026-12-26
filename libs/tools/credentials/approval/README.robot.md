# Approve a personal key check

## Reference approval between separate services

The [private approval channel](src/approval.ts) is exercised by the
[exchange tests](../../../../apps/approver/test/approval-exchange.test.ts).
The [packaged launcher](../../../../infra/dev-stack/private-approval.ts) requires
the Gateway role. Owner and Compose launches use an in-process check.
Submission certificates are never accepted for this exchange. Require TLS 1.3, a dedicated installation
CA, both role certificates and a fresh connection. Reject resumed TLS sessions.

Use [approvalSettings](src/settings.ts) to require the dedicated port and
absolute paths to just one role's certificate, key and the public approval
authority. Before connecting, check that the leaf matches the private key,
the certificates are in date and the sole purpose is TLS client authentication
for Gateway or TLS server authentication for Approver. The [channel](src/approval.ts)
checks the dedicated authority and role names.

Use `approvalServiceName` when issuing a packaged certificate and opening a
connection from Gateway. Accept a single Kubernetes namespace label. Reject
an empty label, a full hostname or a URL. The only allowed Service name is
`approver.<namespace>.svc`. [Certificates](../../../secrets/certificates/src/service-name.ts)
checks both labels before either peer connects. Local tests use a loopback port or resolve the
packaged name to the local test listener. The latter still checks the real
certificate for the full Service name.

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

[Wire examples](test/approval.test.ts) pin message order, exact length,
request fields and nonce format. The TLS exchange also has to reject an
expired permission and a challenge from a different connection or replica.
