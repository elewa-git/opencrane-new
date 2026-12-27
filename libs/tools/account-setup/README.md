# Personal account setup

## What this is

Open the connection store for personal sign-in and renewal without giving
[Server](../../../apps/server/README.md) a credential reader. The key form can
save a verified key. The OAuth form can finish a sign-in attempt.

## Where it fits

This [Tools](../README.md) library runs during Server startup. It opens the
configured [credential store](../../secrets/README.md) privately and selects
the operations for each form. [Accounts](../accounts/README.md) renews an
existing sign-in when a trusted chat turn needs it.

```mermaid
flowchart LR
  server["Server"] -->|Select installed settings| setup["Account setup"]
  setup -->|Open configured store| secrets["Secrets"]
  setup -->|Bind renewal| accounts["Accounts"]
  setup -->|Stage a verified key| key["Key form"]
  setup -->|Finish an attempt| consent["Sign-in form"]
  accounts -->|Check saved selection| events["Event store"]
```

[Agent Gateway](../../../apps/agent-gateway/README.md) opens its own reader
for approved tool calls. The setup library starts no listeners. It limits
which operations Server gets in code. It runs in the same process and does
not isolate files or change which secrets that process can open.

## What it is responsible for

Keep the keyring, recovery journal and stored credentials out of Server's
settings. Keep the original store as the receiver for each operation.

## Processes it handles

1. A missing optional file leaves account setup disabled. Invalid settings stop startup.
2. Server checks membership and authorisation. Its private Gateway client verifies a
   submitted key before the form can stage it.
3. When OAuth is configured, Server supplies its profile lock and event operations
   to the renewal worker. The worker keeps access to the saved generation for recovery.

## How to run or test it

Use the local NATS test binary and run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-account-setup
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/account-setup/test
```

When the private mount is configured, Server opens the setup operations once.
An absent file leaves the form unavailable.

```ts
import { openAccountSetup } from '@opencrane/tools-account-setup/open';

const setup = await openAccountSetup('/run/secrets/connection-custody.json');
const keyForm = setup?.key;
```

## Where to read more

See the [startup contract](README.robot.md), [source guide](src/README.md)
and [test guide](test/README.md). The [Server settings](../../../apps/server/src/runtime/README.md)
keep the two forms separate when registering routes.
