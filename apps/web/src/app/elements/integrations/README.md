# Connection facts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Shared controls](../README.md) › Connection facts

**Getting access to a tool or model**

Open a tool or model → **See which check needs attention** → Resolve that step

A tool can be installed while a member still has no access to it. Showing each check on its
own row makes the missing step easy to find. Every row has a label, a status and an
explanation.

## What it is responsible for

Show the label, status and explanation supplied for each check.
Leave permission decisions and connection requests to the host page.

## Main files

The [fact list](integration-facts.component.ts) accepts prepared facts.
The [template](integration-facts.component.html) and [styles](integration-facts.component.css)
give each check its own row.

## How it connects

The Tools and Models pages show these rows after the website's state code has prepared them.

[Tools](../../features/tools/integrations/README.md) and
[Models](../../features/models/providers/README.md) use the same
[status controls](../status/README.md). [Web state](../../../../state/tools/details/facts/integration-facts-map.ts)
prepares the rows.

### Business logic

- This list only displays facts, while the host page handles permission decisions and
  connection requests.

<details>
<summary>Technical details</summary>

A tool or model can be installed while a member still lacks access to it.
Separate facts make it clear which step needs attention.

</details>

## How to run or test it

Run the [connection checks](../../features/tools/integrations/details/integration-detail.component.spec.ts)
from the repository root. Include an installed tool whose connection is unavailable.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/integration-detail.component.spec.ts'
```
