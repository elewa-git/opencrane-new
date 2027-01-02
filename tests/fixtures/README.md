# Shared test fixtures

[OpenCrane](../../README.md) › [Tests](../README.md) › Shared test fixtures

**Testing OpenCrane before release**

Pick a shared example → **Run the service checks** → Compare the recorded results

## What this is

Tests are easier to compare when suites share the same examples. OpenCrane tests use these
made-up quotes, documents, sign-in services and disposable Computers to repeat a situation
under known conditions. Developers can then investigate a failure without involving a real
customer or supplier.

## Where it fits

Server, Computer, Memory and event log tests use these examples to set up a situation, and
the development stack can run some of them as separate services.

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

### Business logic

- The demo quote and its count of accepted changes last for one process, so a restart clears
  them.
- Credential services let tests rehearse renewal, recovery and revocation with private
  temporary storage.
- Uploaded and downloaded copies of the example PDF must contain the same bytes.
- A restarted Computer is checked for its bridge connection and saved files.
- The disposable Computer uses a test credential and a local model stub, and customer images
  include none of these fixtures.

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

The [temporary NATS server](nats-broker/README.md) gives each test its own event
history. The [temporary NATS cluster](nats-cluster/README.md) waits until several
servers are ready to work together before a test begins. Both use the
[local connection helpers](nats-network/README.md) for disposable credentials
and ports.

[Access check fixtures](authz/README.md) prepare permission stores, databases
and routine histories.

[Handler and recovery fixtures](handlers/README.md) stop work at a known point
so tests can check that recovery neither loses nor repeats an effect.

The [file examples](files/README.md) build the same PDF for uploads and
download comparisons.

Models tests use [signed requests and budget setup](models-requests/README.md),
[membership and ownership setup](models-members/README.md) and
[local configuration](models-runtime/README.md). Other fixtures help check
[accounts](models-accounts/README.md), [ChatGPT](models-chatgpt/README.md),
the [gateway](models-gateway/README.md), [relays](models-egress/README.md) and
[local MCP calls](models-mcp/README.md), which include two Codex request files.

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
