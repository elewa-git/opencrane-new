# Demo MCP test server

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Demo MCP test server

**Testing how assistants use outside tools**

Discover the quote tools → **Read the synthetic quote** → Change its delivery slot

## What this is

Before an assistant works with a supplier's tools, developers need a safe place to try
reading and changing something. This demo server offers one made-up quote with a delivery
slot that can be moved. It contacts no supplier, and public hosting remains untested.

## Where it fits

Development tests and developers call the server to see which tools it advertises and what
each permitted or refused request returns.

The [listener](src/main.ts) runs in its own Node process. Developers use it to
test what an agent can read and change without contacting a supplier. The
[Tools domain](../../../docs/architecture/areas.md#tools-and-accounts) owns which
tools a member can use. This listener checks the tool definition and, if
configured, the test account. It makes no outbound calls.

The [development fixture](../../../infra/dev-stack/test/demo-remote.ts) checks
the local TLS connection. For the agent call path, see the
[Agent Gateway design](../../../ARCHITECTURE.md#agent-gateway-and-approver).
Public hosting remains untested.

```mermaid
flowchart LR
  tests["Development tests"] -->|MCP requests| demo["Demo MCP listener"]
  operator["Operator"] -->|optional test accounts| demo
  demo -->|read or change| quote["One quote in process memory"]
  demo -->|catalogue or result| tests
  tests -.->|check advertised tools| reader["Catalogue parser"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Tool definitions current?"} -->|Yes| yesPath["Permitted caller can change slot"]
  decision -->|No| noPath["Refuse and keep quote"]
```

- A caller can discover the full tool list without signing in.
- The default mode needs no credentials, while the optional mode checks a test key and can
  allow or refuse each of two accounts separately.
- A change based on outdated tool definitions is refused and leaves the quote untouched, so
  the caller must check the current definitions.
- Restarting the server resets the quote and its count of accepted changes.

<details>
<summary>Technical details</summary>

A tool server for synthetic demo quotes with optional credential checks.
It uses [MCP](../../../GLOSSARY.md#mcp-server-tool-server), the tool protocol.
It offers a made-up quote and lets a caller change its delivery slot. Its default mode
needs no credentials. An optional mode checks caller-supplied test keys and account rights.
Each of its two accounts can be allowed or refused independently.

</details>

## What it is responsible for

- Describe the quote tools and an optional account check, their zero cost and the fields an admin reviews.
- Read the quote or change its slot only inside this process.
- Refuse calls that do not match the advertised tool definitions.

## Processes it handles

1. **Discovery.** A caller receives the complete tool list without signing in.
2. **Read.** The read tool returns the synthetic quote and number of accepted changes.
   In credential-checked mode it also names the account whose key arrived; an account
   without permission receives a refusal.
3. **Change.** The write tool checks the catalogue revision, then changes the slot once.
   The revision identifies the tool definitions, not the quote's current state. Two calls
   with the same revision can both succeed; each adds one to the effect count.
   Retrying a change counts it again. Restarting the listener resets the quote.
4. **Refusal.** A stale catalogue revision stops the call before it can change
   the slot. The caller needs to check the current tool definitions.

## How to run or test it

The tool server uses the patched Fastify HTTP server. Its request limits and
checks also run in the ordinary tests.

The [protocol tests](test/server.test.ts) use the same
[catalogue agent](../../../libs/agents/catalogue/src/discover.ts) as Agent Gateway.
The [account tests](test/credentials.test.ts) check who can
change the quote.
Without TLS settings, startup binds only to the local machine on port 18445.

```sh
npm start -w tests/fixtures/demo-mcp
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test --maxWorkers=2
```

## Folders

- [Demo quote service](src/README.md)
- [Tool and credential tests](test/README.md)

## Where to read more

- [Shared test fixtures](../README.md)
- [Protocol, settings and limits](README.robot.md)
- [How to run and host the service](../../../docs/process/demo-tool-server/runbook.md)
