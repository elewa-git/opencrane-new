# Personal credential delivery

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal credential delivery


**Using a member's own account for one approved tool call**

Permission is saved for one call → **Check access again and deliver the credential once** → The remote tool replies

A member's key must reach only the tool they approved, and only for that call. This package
prepares the call, records the release and hands the credential to the remote sender at the last
moment. Callers never receive the credential.

## Where it fits

[MCP sending](../../mcp/sender/README.md) asks for a prepared personal call. The broker uses the
[release checks](../release/README.md) and reads the key from [Secrets](../../../secrets/README.md).
The [remote sender](../../remote/README.md) attaches it to the request.

```mermaid
flowchart LR
  sender["MCP sending"] -->|approved call| prepare["Personal delivery"]
  subgraph package["This package"]
    prepare --> broker["Private broker"]
  end
  broker -->|saved decision and account| release["Release checks"]
  broker -->|read once| secrets["Secrets"]
  broker -->|credential and request| remote["Remote sender"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the saved decision, account and current access still match?"} -->|Yes| yesPath["Record the release and send once"]
  decision -->|No| noPath["Refuse without sending"]
```

- The release is recorded before the credential is read.
- Recovering a lost receipt never sends the credential again.
- Losing access before the send stops the request.
- Only the prepared call is exported. The broker and the credential stay inside the package.

## How to run or test it

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/broker
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/broker/test
```

[Source guide](src/README.md) · [Tests](test/README.md) · [Technical guide](README.robot.md)
