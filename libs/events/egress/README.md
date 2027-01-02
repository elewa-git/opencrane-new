# Outbound connections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Outbound connections

**Controlling which websites an assistant can reach**

Save the allowed websites → **Check the requested host** → Record the closed connection

## What this is

An organisation may want its assistants to browse only certain websites. This package checks
the saved list of public websites and the report made after a connection closes. That report
comes from the relay, which opens the connection for the assistant. A separate rule can name
one secure host and port for a person, an assistant or the whole organisation.

## Where it fits

This [Events](../README.md) package checks data in memory.
[Computers](../../computers/destinations/README.md) saves an administrator's
website choices through Event Store. [Isolation](../../isolation/README.md)
reads the list and uses these refusal codes when an HTTPS call fails. [Models](../../models/decisions/egress/src/egress-admission.ts)
checks a proposed connection before the relay opens it. The
[audit filters](../../projections/audit/history/src/audit-filters.ts) distinguish an
administrator’s changes from an observed connection. Parsing a saved record
grants no access and starts no network connection.

```mermaid
flowchart LR
  admin["Admin API<br/>website settings"] -->|checks the list| commands["Computers<br/>save the list"]
  commands -->|appends a change| store["Event Store<br/>append one change"]
  commands -.-> host["Egress<br/>website lists and rules"]
  isolation["Isolation<br/>check HTTPS"] -.->|rules and refusal codes| host
  history["Projections<br/>audit history"] -.-> host
  relay["Models<br/>relay a connection"] -.-> result["Egress<br/>connection result"]
  result -.-> host
```

### Business logic

- Internal names are refused, and hostnames and ports must be valid.
- A name typed in capitals is saved in lower case, and each website list records who changed
  it.
- A connection report gives the connection time and bytes exchanged, and its permit must
  match the one in the receipt.
- Reading a saved rule grants no access and opens no connection.

## What it is responsible for

- Name the reasons a remote service or the network refused a request.
- Check hostnames and ports and reject internal names.
- Validate a saved rule and the person who issued it.
- Check the organisation's list of websites, who changed it and which stream holds it.
- Tie an observed connection to the permit and request that opened it.

## Processes it handles

An administrator enters `EXAMPLE.COM`. The command checks the public name
and saves `example.com`. Replay requires the saved spelling. When a connection
closes, the relay reports when it connected and how many bytes it exchanged.
The permit in the receipt must match the permit in the observation.

## How to run or test it

Run these checks from the repository root without a live gateway.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-egress
nice -n 10 npx vitest run libs/events/egress/test tests/events/computers/test/egress-domains.test.ts
```

For example, prepare the HTTPS destination for a command.

```ts
import { egressDestinationSchema } from '@opencrane/events-egress';

const destination = egressDestinationSchema.parse({ host: 'example.com' });
```

## Where to read more

See the [record formats](README.robot.md), [validators](src/README.md),
[host examples](test/README.md) and [event catalogue](../../../docs/architecture/events.md).
