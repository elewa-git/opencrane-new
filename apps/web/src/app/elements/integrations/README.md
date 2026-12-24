# Connection facts

A tool or model can be installed while a member still lacks access to it.
Separate facts make it clear which step needs attention.

## What it is responsible for

Show the label, status and explanation supplied for each check.
Leave permission decisions and connection requests to the host page.

## Main files

The [fact list](integration-facts.component.ts) accepts prepared facts.
The [template](integration-facts.component.html) and [styles](integration-facts.component.css)
give each check its own row.

## How it connects

[Tools](../../features/tools/integrations/README.md) and
[Models](../../features/models/providers/README.md) use the same
[status controls](../status/README.md). [Web state](../../../../state/tools/details/facts/integration-facts-map.ts)
prepares the rows.

## How to run or test it

Run the [connection checks](../../features/tools/integrations/details/integration-detail.component.spec.ts)
from the repository root. Include an installed tool whose connection is unavailable.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/integration-detail.component.spec.ts'
```
