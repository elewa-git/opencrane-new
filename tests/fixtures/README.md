# Shared test fixtures

## What this is

Use the same example services and documents across test suites and the
development stack.

## Where it fits

The [development stack](../../infra/dev-stack/README.md) can start a fixture
as a separate service. Tool tests can also send requests in memory.
Server tests and browser checks share a document without starting a service.

```mermaid
flowchart LR
  auth["Sign-in tests"] -->|local requests| provider["Identity provider"]
  tests["Tool tests"] -->|in memory| demo["Demo tool server"]
  stack["Development stack"] -->|local requests| demo
  demo -->|read or change| quote["Synthetic quote"]
  stack -->|build a document| pdf["Example PDF"]
  server["Server tests"] -->|upload| pdf
  server -->|deliver| computer["Disposable Computer"]
  cluster["NATS cluster tests"] -->|receipts and retained events| history["History checks"]
  checks["Computer and Memory tests"] -->|bridge| computer
  computer -->|model request| stub["Local model stub"]
```

## What it is responsible for

The [demo MCP server](demo-mcp/README.md) supplies a quote, checks optional
test credentials and counts accepted changes. Its data lasts for one process.

The [local identity provider](auth/README.md) signs in a test user and answers
requests from the real OpenID Connect client.

[Credential services](credentials/README.md) provide a local sign-in provider
and private storage for renewal, recovery and revocation tests.

[In-memory logs](logging/README.md) let Server, Ops and Observability tests
check the exact text a service wrote, including which details it hid.

[NATS history checks](nats/README.md) compare receipts and saved events after
a cluster loses its leader or temporarily stops accepting writes.

The [file examples](files/README.md) build the same PDF for uploads and
download comparisons.

The [disposable Computer](computer/README.md) runs the selected image with
a test credential and local model stub. No customer image includes these fixtures.

## Processes it handles

Discover available tools, read a quote, change the delivery slot and check
what happens when a caller lacks permission. Upload a file and compare the
downloaded bytes with the original document. Restart a Computer and
check whether the bridge and saved files survive.

## How to run or test it

Run the fixture checks from the repository root.

```sh
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test
```

## Where to read more

- [Tool protocol, credentials and request limits](demo-mcp/README.robot.md)
- [Tools and accounts](../../libs/tools/README.md)
- [Shared tests](../README.md)
