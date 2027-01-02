# Integration facts for access settings

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Integration facts for access settings

Gather saved integration records → **Check the facts** → Show the access settings

## What this is

This package checks the facts shown beside an integration's access settings. They cover whether the integration is installed, how its account stands, who has been granted it and whether it is available.

These facts come from several saved records. A person deciding who may use an integration needs them in one dependable shape, with unknown or unfinished states clearly named. The package provides that shape as `integrationFactsSchema`.

## Where it fits

The tool catalogue in `libs/tools/catalogue/access/src/facts.ts` builds the response and passes it to this schema. It gets back a checked, typed set of facts, or an error if the response does not match.

```mermaid
flowchart LR
  Catalogue["Tool catalogue facts"]
  Facts["@opencrane/protocol-tools-facts"]
  Events["Event field, grant and catalogue schemas"]
  Protocol["Receipt progress, availability and membership schemas"]
  Publication["@opencrane/protocol-tools-publication"]
  Zod["zod"]

  Catalogue -.->|imports| Facts
  Facts -.->|imports| Events
  Facts -.->|imports| Protocol
  Facts -.->|imports| Publication
  Facts -.->|imports| Zod
  Catalogue -->|passes the response| Facts
  Facts -->|returns checked facts or throws| Catalogue
```

### Business logic

- An installed integration has the status `registered` and points to the event that recorded it.
- The account status can say that no account is required, that verification is unavailable or that the state is unknown.
- The audience comes from saved grants. A response carries at most 100 of them.
- Each grant shows its recipient, whether it is granted or revoked, its membership status and its progress.
- Publication is `disabled`, `applying`, `unknown` or `ready`.

```mermaid
flowchart TD
  Start["Integration facts response"] --> Shape{"Do all fields match the schema?"}
  Shape -->|No| Refuse["Refuse the response"]
  Shape -->|Yes| Limit{"Are there 100 grants or fewer?"}
  Limit -->|No| Refuse
  Limit -->|Yes| Accept["Return the checked facts"]
```

## What it is responsible for

The package owns the combined shape of the integration facts, including the saved grant and publication details within it.

Its callers read the records and decide what the facts should say. Shared rules for identifiers, grants, account modes, receipt progress, publication results, availability and membership belong to the packages it imports.

## Processes it handles

1. Receive a complete integration facts response.
2. Check the installation, account, audience and availability sections.
3. Return typed facts, or report the fields that failed.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/facts
```

The behaviour tests are described in the [test guide](test/README.md).

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
- [Test guide](test/README.md)
