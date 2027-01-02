# Demo tool server contract

For people, read [README.md](README.md) first.
Part of #45, P3-4 PR 7. Owner hosting decision: this VPS, 178.62.34.187, separate process/port.

## Protocol and ownership

POST `/` accepts `server/discover`, `tools/list` and `tools/call`, with a JSON-RPC id.
Protocol header and `params._meta.io.modelcontextprotocol/protocolVersion` are `2026-07-28`.
The `mcp-method` and `mcp-name` headers agree exactly with the request. Replies are JSON.
`parseJson` and `checkHeaders` in [server.ts](src/server.ts) enforce the body and header rules.
Check at most 32 entries each in client capabilities and turn metadata. Capabilities may
contain nested JSON. Only strings, numbers and booleans may appear as turn metadata values.
Bounded Codex metadata follows `libs/tools/mcp/policy/src/mcp.ts`; discovery needs only protocol metadata.
Bodies are limited to 16 KiB. Duplicate JSON fields, malformed UTF-8, batches, notifications,
initialisation, cursors, sessions, unknown fields and methods are refused.
The default mode also refuses credentials.
Errors use fixed codes and never return request values apart from a valid JSON-RPC id.
Logging is disabled. The process makes no outbound requests and performs no retries.

Both catalogue responses are complete, public, and have `ttlMs: 300000`.
Discovery includes serverInfo, capabilities.tools and experimental `io.opencrane/expectedRevision`.
Each tool declares integer `io.opencrane/costCents: 0` and `io.opencrane/review` in `_meta`.
The server declares; the admin review locks the exact definitions; changes remain held.
Recommended reviewed modes: `read_fixture_quote` Allow, `change_delivery_slot` Ask.
Both accept only `quoteId: DEMO-001`; the write also requires `slot: morning | afternoon`.
Every argument is named in the safe review fields. No arbitrary text is accepted.

`x-opencrane-mcp-revision` must equal the existing `catalogueDigest` of complete lossless
per-tool definition digests. The fixed catalogue cannot change through HTTP. Revision checking,
argument validation and the fixture change run synchronously, without an intervening await.
The header guards against changed tool definitions, not changed fixture state. Two concurrent
accepted calls with the same digest each apply once and return effectCount 1 then 2 on a fresh
process. There is no fixture-state precondition.
One accepted write increments effectCount once, even if it sets the same slot. Repeated requests
are new calls: an uncertain result must not be retried. There is no durable deduplication claim.
Only synthetic memory changes; nothing is written to the event store, database or supplier.
The quote starts at 12500 euro cents, morning, zero effects; every process start resets it.

## Credential-checked mode

`createDemoServer(https, { accounts })` accepts exactly two caller-supplied synthetic
accounts with `{ account, key, permitted: boolean }`. Each account has its own permission.
Account names and keys must differ. No test key is written in source.
Discovery remains public. Calls require the requester's key in `Authorization: Bearer`.
Missing and unknown keys return `invalid_request`. A permitted account can read and
change `DEMO-001`; an account without permission receives `isError: true`,
`reason: not_permitted`. Both accounts may be permitted for concurrent personal calls.
Arguments cannot select an account. Successful quote results and refused tool results
name `actedAs`. `who_am_i` accepts `{}` and returns `subject` and `actedAs` without
changing anything. Its optional `check` argument defaults to `account`.
This mode has separate tool definitions. Its catalogue digest is
`ba1b210f9a6f369a3d54849741f1f6a8e37642e40e3c56e9066198a756597d66`.
The default catalogue digest stays
`51d3cf7b1be76c944cef472f37073c06abd87d0f22c47e509023df8019e1cb7d`.

## Settings and checks

| Setting | Default | Meaning |
| --- | --- | --- |
| `DEMO_ACCOUNTS_FILE` | Unset | Private JSON file containing the two accounts; enables credential checks. |
| `PORT` | `18445` | Separate TCP port, integer 1024–65535; startup refuses an occupied port. |
| `TLS_CERT_PATH` | Unset | Path to the trusted hostname certificate chain in PEM format. |
| `TLS_KEY_PATH` | Unset | Path to its private key; never pass or print its value. |

A loopback child with a Node interprocess communication channel may request
`PORT=0`. After Fastify starts listening it sends one `{ port: number }` message
with the assigned TCP port. The parent validates the port before forwarding a
request. Standalone and TLS launches still reject port zero.

Both TLS paths must be supplied together. With TLS, the listener binds 0.0.0.0; otherwise
it binds 127.0.0.1 for local checks only. SIGTERM/SIGINT close the listener.
The [runbook](../../../docs/process/demo-tool-server/runbook.md) records deployment blockers and
start, stop and status commands for the transient user systemd unit. Systemd owns the process;
no shell keeps a numeric PID or signal trap. The unit is collected when the process exits.
Tests import `discoverInventory` from `@opencrane/agents-catalogue/discover` to read the
advertised catalogue. The listener has no runtime dependency on that package.
They exercise protocol refusals before effects, metadata, revision
checks, concurrent accepted calls, id echo, JSON HTTP replies and reset on restart.
The oversized, malformed UTF-8 and tools/list argument fixtures otherwise satisfy the request
contract, so each test fails when its corresponding guard is removed. Tests need no external
services.
Source and reused `@opencrane/events`: repository AGPL-3.0-or-later. Fastify 5.12.6 and
Zod 4.6.6: MIT, checked in installed LICENSE files. Node uses its standard library.
No new third-party dependency, runtime image or product API/event is introduced.
