# Reading a private command

Check the bytes supplied by Node before a private route uses them.

## What it is responsible for

Check the size, text encoding and JSON. Leave the original spelling of each
number and the order of the fields intact.

## Main files

[The request reader](decision-request-body.ts) can return the original bytes
for Gateway or decoded text for a local route. It checks for a disconnected
client and shares the response size limit with the personal provider route.

[Signed values](signed-value.validator.ts) keep extra fields and the original
order while the receiving route checks the signature.
[The command type](signed-value.types.ts) follows the same validator.

## How it connects

The [private routes](../../main/src/admission/README.md) pass an existing request.
The caller decides whether an empty body is allowed and checks permissions.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/decision-request/test` from the root.
No network services are needed.
