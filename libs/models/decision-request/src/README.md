# Reading a private command

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Private decision requests](../README.md) › Reading a private command

**Checking a private service request**

Receive the raw request → **Check its size and format** → Return the original content

A signed command can fail its signature check if a number is rewritten or two fields change
places. This code checks the size, encoding and JSON of an incoming command while keeping
the original spelling and order.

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

The private routes pass in a request they have already received, then use the original bytes
or decoded text to check its signature.

The [private routes](../../main/src/admission/README.md) pass an existing request.
The caller decides whether an empty body is allowed and checks permissions.

### Business logic

- Extra fields stay in place until the receiving route has checked the signature.
- The calling route decides whether an empty body is allowed and whether the sender has
  permission.

<details>
<summary>Technical details</summary>

Check the bytes supplied by Node before a private route uses them.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/decision-request/test` from the root.
No network services are needed.
