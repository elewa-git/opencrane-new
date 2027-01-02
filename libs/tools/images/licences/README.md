# Licences in a hosted tool image

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Hosted tool images](../README.md) › Licences in a hosted tool image

**Approving a hosted tool image**

Check the publisher's signature → **Review packages and notices** → Return the licence result

## What this is

A tool image can carry software whose licence terms nobody has read, including files that a
later layer deleted. This check compares the image's layers and packages with a review
written by an operator. If the licence check does not pass, a new tool cannot start.

## Where it fits

The private worker collects the result and asks Ops to save the decision, while the
vulnerability checker can reuse the verified package list before the temporary files are
removed.

The [local reader](../inputs/README.md) supplies the image, operator review
and scanner paths. [Publisher verification](../verification/README.md)
checks the signature on the exact files that the licence checker inspects.
[Ops](../../../../apps/ops/src/dispatcher/images/checks.ts) starts Syft and the Python policy checker.
The [private worker](../../../../infra/clamav/image-worker.mjs) collects
the results and asks the [Ops writer](../../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
to save the decision.

```mermaid
flowchart LR
  inputs["Image reader"] -->|supplies approved files| licences["Licence check"]
  licences -->|checks the copied image| publisher["Publisher verification"]
  licences -->|requests an inventory| ops["Ops"]
  ops -->|starts| syft["Local Syft binary"]
  ops -->|runs the review| policy["Computer licence policy"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do contents meet the review and policy?"} -->|Yes| yesPath["Licence check passes"]
  decision -->|No| noPath["Tool cannot start"]
```

- An operator must review every package, including those in files deleted by a later layer.
- A package or notice that fails the licence policy leads to a rejection, and the tool
  cannot start.
- An unavailable scanner gives a separate result from a rejected licence, and it also keeps
  the tool from starting.
- The private report stays on the machine that ran the check.

## What it is responsible for

Compare the bytes of every layer against the operator's review. Run the checked
copy of Syft, a tool that lists installed packages. Apply the
[Computer licence policy](../../../../apps/computer/check-licences.py)
to the notices and package list. Keep the private report on this machine.

## Processes it handles

The checker works in a private directory. It can share the verified inventory
with the vulnerability checker before it removes the temporary files.
A rejected licence and an unavailable scanner produce different results.
Neither result permits a new tool to start.

## How to run or test it

Pass the existing image reader and the operator's local tool settings.
The caller must supply current publisher trust separately from the request.

```ts
import { inspectHostedLicences } from '@opencrane/tools-images-licences';

const licence = await inspectHostedLicences(request, trust, read, tools);
```

Run from the repository root. The policy test uses Python 3. The
[inventory checks](../inputs/test/README.md) also use Cosign and Syft.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/licences
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/licences/test
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/inputs/test/hosted-licences.test.ts
```

## Where to read more

See [hosted images](../README.md), the [checker](src/README.md),
[examples](test/README.md) and [exact review rules](README.robot.md).
