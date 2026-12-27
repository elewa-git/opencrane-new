# Signed budget command replies

## Private budget connection

The explicit `@opencrane/budgets-commands/transport` export checks the keys
described in `@opencrane/budgets-commands/transport.types`. Trust only the
installation’s budget authority (`CN=opencrane-budget-command`). Each role
gets one current certificate, its own private key and one public issuer.
Require TLS 1.3 with client and server authentication.
[Certificate checks](../../secrets/certificates/src/peers.ts) require the
subject and sole permitted use for the role supplied by Budget.

- `CN=opencrane-budget-gateway` must have client use only. The listener
  refuses an unverified peer or a resumed session.
- `CN=opencrane-budget-writer` must have server use only. Keep the standard
  hostname check alongside this role check.

Use `ensureBudgetCommandCredentials(directory)` in
[local tests](../../../infra/dev-stack/key-check-certificates.test.ts) for
a loopback certificate. Supplying a namespace requires a fresh pair in a
separate directory. `budgetServiceName` uses [Certificates](../../secrets/certificates/src/service-name.ts)
to build exactly `budget.<namespace>.svc`. This must be the only DNS name on
the writer certificate. The issuer refuses an extra name, a wildcard, the
wrong namespace or an IP alternative. Keep local certificates off that route.

The [Gateway client](../../../apps/agent-gateway/src/commands/README.md)
opens a fresh connection per `POST /budgets`. It bounds requests and replies
to one MiB each and ends the exchange after five seconds. The
[listener](../../../apps/budget/src/README.md) passes the original signed
command to the existing writer. Only tests configure this connection.

## Settlement identities

Use `ensureSettlementCredentials(directory, namespace?)` in
[local tests](../../../infra/dev-stack/key-check-certificates.test.ts).
`settlementTls` trusts `CN=opencrane-budget-settlement`, separate from the
issuer for spending changes. Use TLS 1.3 and one role per certificate.

- `CN=opencrane-budget-dispatcher` sends a reference to a saved event.
  `settlementDispatcher` refuses reused sessions or a different role.
- `CN=opencrane-budget-settlement-writer` identifies the listener.
  `checkSettlementWriter` checks both the role and host. With a namespace,
  require the single name `budget.<namespace>.svc`.

The writer checks the saved evidence before settling a charge. The
dispatcher cannot use this certificate to change a spending limit.

## Usage identities

`usagePath` is `/usage` on the writer’s dedicated test port.
`ensureUsageCredentials(directory, namespace?)` gives usage tests their
own issuer, `CN=opencrane-budget-usage`. Use `usageTls` to verify the
matching private key and issuer for each role.

- `CN=opencrane-budget-usage-gateway` reports provider usage.
  `usageGateway` requires a fresh connection from that client.
- `CN=opencrane-budget-usage-writer` receives a report.
  `checkUsageWriter` checks both the role and the selected host.

The two roles cannot submit a signed spending change or settle a saved event.
A command or settlement certificate cannot stand in for either usage role.

## Private budget replies

Server uses [budgetReply](src/command-reply.ts) from `@opencrane/budgets-commands`
after sending a signed request to Agent Gateway. HTTP 200 requires the original
command ID, payer, amount and member. A stop must name the event that caused it.
The current spending summary can be newer than the receipt. A 409 response
returns current spending without a receipt. Only a 422 reply with
`spending_choice_unavailable` lets the editor offer a different payer.
HTTP 400, 403 and 503 report a refusal. Other replies fail without confirming
the change. Check the original command ID before retrying a lost reply.
