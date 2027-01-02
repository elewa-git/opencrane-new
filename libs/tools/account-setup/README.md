# Personal account setup

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Personal account setup

**Connecting a personal account**

Server starts up → **Open the private credential store** → Member submits a key or signs in

## What this is

Members connect their own accounts to tools, and those keys and sign-ins need a private
home. As Server starts, account setup opens that store and hands each form only the
operations it needs. One form can save a verified key and the other can finish a sign-in
attempt.

## Where it fits

Server uses the returned operations to register the two forms, and the accounts package uses
the renewal operation when a trusted chat turn needs an existing sign-in refreshed.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the settings file present?"} -->|Yes| yesPath["Valid settings open the store"]
  decision -->|No| noPath["Account setup stays disabled"]
```

- If the optional settings file is missing, account setup stays disabled and the form is
  unavailable. Invalid settings stop startup.
- A submitted key can be staged only after Server has checked membership and authorisation
  and its private Gateway client has verified the key.
- When OAuth sign-in is configured, Server gives the renewal worker its profile lock and
  event operations. The worker can still read the saved version needed for recovery.
- The limits apply to the operations Server receives in code. Everything runs in one
  process, so files and the secrets that process can open are not isolated.

<details>
<summary>Technical details</summary>

Open the connection store for personal sign-in and renewal without giving
[Server](../../../apps/server/README.md) a credential reader. The key form can
save a verified key. The OAuth form can finish a sign-in attempt.

</details>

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
