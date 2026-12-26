# Signed budget command replies

## Private budget replies

Server uses [budgetReply](src/command-reply.ts) from `@opencrane/budgets-commands`
after sending a signed request to Agent Gateway. HTTP 200 requires the original
command ID, payer, amount and member. A stop must name the event that caused it.
The current spending summary can be newer than the receipt. A 409 response
returns current spending without a receipt. Only a 422 reply with
`spending_choice_unavailable` lets the editor offer a different payer.
HTTP 400, 403 and 503 report a refusal. Other replies fail without confirming
the change. Check the original command ID before retrying a lost reply.
