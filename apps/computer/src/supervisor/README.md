# Computer supervisor

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Computer supervisor

**Stopping an assistant's computer**

A stop is requested → **The supervisor closes access and checks processes** → The stop client receives a receipt

When a computer is told to stop, someone needs evidence that its work has really ended. The
supervisor closes access first, then checks that execution has finished. It also tracks the
identity of the active computer and its processes.

## What it is responsible for

Track the identity of the active computer and its processes. Stop requests close access
before the supervisor checks that execution has ended.

## Main files

- [service-protection.ts](service-protection.ts) opens the local proof sockets for protected
  processes.
- [credential-identity.ts](credential-identity.ts) checks the installed lifecycle credential.
- [execution-inventory.ts](execution-inventory.ts) checks process and thread identities.
- [supervisor-stop.ts](supervisor-stop.ts) owns the stop request and its receipt.
- [stop-processes.py](stop-processes.py) ends the processes selected by the supervisor.

## How it connects

The entrypoint starts supervision, the stop client asks for a receipt and the credential
installer uses the verified identity.

The [entrypoint](../entrypoint.ts) starts supervision. The [stop client](../stop-executor.ts)
requests a receipt through the supervisor's local socket. The [credential
installer](../install-credential.ts) uses the verified identity.

### Business logic

```mermaid
flowchart TD
  decision{"Has execution ended?"} -->|Yes| yesPath["Issue the stop receipt"]
  decision -->|No| noPath["Withhold the receipt"]
```

- Access closes before the supervisor checks that execution has ended.
- The supervisor selects which processes to end and owns the stop receipt.
- The installed lifecycle credential is checked against its expected identity.

<details>
<summary>Technical details</summary>

Manage the lifecycle checks that only the supervisor can perform on the running computer.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation/execution-inventory.test.ts
```
