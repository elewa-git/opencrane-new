# Shared test fixtures

## What this is

Run a local tool server with made-up data to check how OpenCrane handles
a supplier's responses.

## Where it fits

The [development stack](../../infra/dev-stack/README.md) can start a fixture
as a separate service. Tests can also send requests in memory. The fixture
uses the same public library contracts as the caller.

```mermaid
flowchart LR
  tests["Tool tests"] -->|in memory| demo["Demo tool server"]
  stack["Development stack"] -->|local requests| demo
  demo -->|read or change| quote["Synthetic quote"]
```

## What it is responsible for

The [demo MCP server](demo-mcp/README.md) supplies a quote, checks optional
test credentials and counts accepted changes. Its data lasts for one process.
No customer image includes these test services.

## Processes it handles

Discover available tools, read a quote, change the delivery slot and check
what happens when a caller lacks permission.

## How to run or test it

Run the fixture checks from the repository root.

```sh
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test
```

## Where to read more

- [Tool protocol, credentials and request limits](demo-mcp/README.robot.md)
- [Tools and accounts](../../libs/tools/README.md)
- [Shared tests](../README.md)
