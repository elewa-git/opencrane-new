# apps/demo-mcp

## What this is

A tool server for synthetic demo quotes with optional credential checks.
It uses [MCP](../../GLOSSARY.md#mcp-server-tool-server), the tool protocol.
It offers a made-up quote and lets a caller change its delivery slot. Its default mode
needs no credentials. An optional mode checks caller-supplied test keys and account rights.
Each of its two accounts can be allowed or refused independently.

## Where it fits

This separate application sits beside the product back end and the Odoo tool server.
The product can discover it through the ordinary remote-tool connection. Development
checks use a guarded local TLS fixture. Public hosting remains untested.

```mermaid
flowchart LR
  apps["apps: applications"] --> demo["demo-mcp: synthetic tools"]
  apps --> server["server: product back end"]
  operator["Operator<br/>synthetic account settings"] -->|enables optional key checks| demo
  apps --> odoo["odoo-mcp: Odoo tools"]
  server -.->|remote MCP when deployed| demo
  demo -.->|tests use the inventory helper| server
```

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
   Restarting the process resets the fixture. No supplier or product record changes.

## How to run or test it

The tool server uses the patched Fastify HTTP server. Its request limits and
checks also run in the ordinary tests.

Tests use the server’s test helper to check the demo catalogue with the real inventory parser.
Without TLS settings, startup binds only to the local machine on port 18445.

```sh
npm start -w apps/demo-mcp
nice -n 10 npx vitest run apps/demo-mcp/test --maxWorkers=2
```

## Folders

- [Demo quote service](src/README.md)
- [Tool and credential tests](test/README.md)

## Where to read more

- [Application index](../README.md)
- [README.robot.md](README.robot.md): exact protocol, settings and limits.
- [Runbook](../../docs/process/demo-tool-server/runbook.md): lifecycle and hosting prerequisites.
