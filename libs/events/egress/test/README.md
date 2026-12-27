# Public hostname examples

Exercise host checks without making an outbound connection.

## What it is responsible for

Keep reserved names out of new destinations and saved records.

## Main files

[Destination tests](egress.test.ts) exercise internal names and their subdomains.

## How it connects

The cases use the [public host check](../src/egress.ts). The
[registry tests](../../../../tests/events/computers/test/egress-domains.test.ts) check the stored actor
and stream separately.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
