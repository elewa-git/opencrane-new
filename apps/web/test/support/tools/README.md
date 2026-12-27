# Tool settings test helpers

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website and browser tests](../../README.md) › [Website test helpers](../README.md) › Tool settings test helpers

**Checking tool settings**

Prepare a tool response → **Submit an access or setup choice** → Check the resulting page

People grant and remove access to tools, while administrators add and publish them. These
helpers simulate the replies for those tasks, including unfinished package checks and
missing evidence. A failure can mean that a form submitted the wrong choice or a page
mishandled incomplete information.

## What it is responsible for

Supply the responses for a registration, publication review or personal connection.
Check what an access form submitted before simulating its result.

## Main files

- [Personal commands](personal-tool-commands.ts) check assistant choices and
  revocations against the [reply types](personal-tool-replies.types.ts).
- [Installation replies](tool-installation.types.ts) describe remote addresses and
  packages, including checks that have not finished yet.
- [Publication replies](tool-publication.types.ts) let a test withhold evidence
  or delay a status update.

## How it connects

The Tools screen tests use these replies with the normal stores and check each submitted
form before simulating its result.

The [Tools screens](../../../src/app/features/tools/README.md) exercise their
normal stores. Protocol supplies the accepted fields. Tests also check how a
page responds to incomplete information.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/**/*.spec.ts'
```
