# Computer supervisor

Manage the lifecycle checks that only the supervisor can perform on the running computer.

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

The [entrypoint](../entrypoint.ts) starts supervision. The [stop client](../stop-executor.ts)
requests a receipt through the supervisor's local socket. The [credential
installer](../install-credential.ts) uses the verified identity.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation/execution-inventory.test.ts
```
