# Private Memory test catalogue

Let Server, Computer and the native checks prepare the same reviewed Memory tools
for one private assistant turn.

## What it is responsible for

Supply example policy, identity and tool records. Keep the examples separate
from the production checks that decide which tools a caller may use. These
fixtures do not enable semantic Recall or change the saved facts.

## Main files

[Private catalogue](private-catalogue.ts) sets up a caller and its turn grant.
Its `privateToolOffer` helper lists the tools the Computer expects to discover.

## How it connects

The [Tools catalogue](../../../../../libs/tools/catalogue/README.md) checks the offer.
The [Computer tests](../../../../../apps/computer/test/private/README.md) exercise
thread isolation, while Server tests check the grant and tool choices.

## How to run or test it

From the repository root, run each side with the same checkout.

```sh
nice -n 10 npx vitest run apps/server/test/private-memory-catalogue.test.ts
nice -n 10 npx vitest run apps/computer/test/private/private-thread-loads.test.ts
```
