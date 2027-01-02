# Workload keys

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Workload keys

**Trusting requests between services**

Start an assistant's computer → **Sign and verify its pass** → Check what it may do

## What this is

When an assistant's computer contacts a service, that service needs to know the request is
genuine. The computer carries a short-lived signed pass, which can be checked with a public
key. This package gives the signer and the checker one shared definition of how passes are
signed.

## Where it fits

Within [Auth](../README.md), the [issuer and verifier](../tokens/src/tokens.ts)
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

### Business logic

- Only the agreed signature algorithm is accepted.
- Signing and checking stay separate, so neither process needs the other's private key.
- The private launcher reads a file of public keys when it starts, and an empty list or a
  private key in that file stops startup.
- A valid pass identifies its holder, and the receiving service still checks whether the
  request is allowed.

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
nice -n 10 npx vitest run libs/auth/workloads/test libs/auth/tokens/test/tokens.test.ts
```

The issuer imports the value for the signature header.

```ts
import { algorithm } from '@opencrane/auth-workloads/public-keys';

const header = { alg: algorithm, kid: 'lifecycle' };
```

## Where to read more

See the [key contract](README.robot.md), [source guide](src/README.md)
and [service token checks](../main/README.robot.md).
