# Workload keys

## What this is

Identify the public keys used to verify short-lived service and computer tokens.
A pass identifies its holder. The service still has to check
whether the holder may carry out the request.

## Where it fits

Within [Auth](../README.md), the [issuer and verifier](../main/src/tokens.ts)
use the same algorithm. [Ops](../../../apps/ops/README.md) sends a pass to a
computer. The service receiving a request verifies the pass before checking
access. This package runs in those processes and stores no keys or sessions.

```mermaid
flowchart LR
  ops["Ops"] -->|requests a pass| issuer["Auth issuer"]
  issuer -.-> keys["Workload keys"]
  issuer -->|short-lived pass| computer["Computer"]
  computer -->|signed request| service["Receiving service"]
  service -->|checks the pass| verifier["Auth verifier"]
  verifier -.-> keys
  launcher["Private launcher"] -.-> keys
```

## What it is responsible for

Give both sides of a signed request one definition of the signature algorithm.
The [main package](../main/README.md) loads the signing key and verifies the
audience, expiry and identity in each pass.

## Processes it handles

When a computer starts, its issuer signs a pass using the agreed algorithm.
The verifier accepts only that algorithm. Neither process has to obtain
the other process's private key. At startup, the
[private launcher](../../../apps/server/src/models-main.ts) reads a file of
public keys. An empty list or a private key in that file stops startup.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/auth-workloads
nice -n 10 npx vitest run libs/auth/workloads/test libs/auth/main/test/tokens.test.ts
```

The issuer imports the value for the signature header.

```ts
import { algorithm } from '@opencrane/auth-workloads/public-keys';

const header = { alg: algorithm, kid: 'lifecycle' };
```

## Where to read more

See the [key contract](README.robot.md), [source guide](src/README.md)
and [service token checks](../main/README.robot.md).
