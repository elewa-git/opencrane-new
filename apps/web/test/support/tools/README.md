# Tool settings test helpers

Test how a person grants or removes tool access and how administrators add tools.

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

The [Tools screens](../../../src/app/features/tools/README.md) exercise their
normal stores. Protocol supplies the accepted fields. Tests also check how a
page responds to incomplete information.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/**/*.spec.ts'
```
