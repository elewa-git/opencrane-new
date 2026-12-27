# Public hostname examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Outbound connections](../README.md) › Public hostname examples

**Controlling which websites an assistant can reach**

Enter a website name → **Test for reserved names** → Save only public destinations

An assistant's list of websites should never point at a private internal service. These
tests try internal names and their subdomains against the public host check. Every case runs
without making an outbound connection.

## What it is responsible for

Keep reserved names out of new destinations and saved records.

## Main files

[Destination tests](egress.test.ts) exercise internal names and their subdomains.

## How it connects

The cases use the [public host check](../src/egress.ts). The
[registry tests](../../../../tests/events/computers/test/egress-domains.test.ts) check the stored actor
and stream separately.

### Business logic

- A failure means a reserved internal name could enter a new destination or be accepted from
  a saved record.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
