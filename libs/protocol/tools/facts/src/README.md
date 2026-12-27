# Integration facts source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Integration facts for access settings](../README.md) › Integration facts source

This folder defines the checked shape of the facts shown with an integration's access settings.

## Main file

[`integration-facts.ts`](integration-facts.ts) exports `integrationFactsSchema`. Its private helpers describe record identifiers, dates, saved grants and publication details.

## Boundaries

The code checks data supplied by a caller. Loading records, granting access and publishing tools happen elsewhere. Shared field rules come from the event and protocol packages it imports.

## Who uses it

The tool catalogue in `libs/tools/catalogue/access/src/facts.ts` checks its finished response here. It also reuses the publication fields when preparing that response.

## Check a change

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/facts
```

See the [technical guide](../README.robot.md) for every field and the [test guide](../test/README.md) for the covered behaviour.
