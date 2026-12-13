# Odoo tool server

## What this is

This standalone prototype reads draft sales orders from Odoo. No other
OpenCrane application calls it. The Odoo entry in the app catalogue uses
the same connection process as other MCP servers. It does not start this
prototype or send it credentials.

[Issue #1052](https://github.com/elewa-git/opencrane-new/issues/1052)
tracks removing the prototype from the product workspace.

## Where it fits

This is in the tool servers layer under `apps`, alongside the back end and assistant
computers. A [tool server](../../GLOSSARY.md#mcp-server-tool-server) gives an AI agent
named actions through MCP, a shared standard for tool calls. Test callers use this
server directly with an Odoo account's access key.

```mermaid
flowchart LR
  apps["apps<br/>applications"] --> adapter["apps/odoo-mcp<br/>Odoo tool server"]
  apps --> server["apps/server<br/>back end"]
  apps --> computer["apps/computer<br/>assistant computers"]
  caller["Test caller"] -->|reads an order| adapter
  adapter -->|checks account access| odoo["Odoo<br/>business software"]
  adapter -.->|reads exact JSON| events["libs/events<br/>shared data rules"]
```

## What it is responsible for

- Describes its read and note-changing tools without contacting Odoo.
- Reads one complete draft order using the account supplied for that request.
- Returns the order as Odoo holds it, a safe copy for showing on screen, and a
  fingerprint so later changes can be spotted.
- Refuses orders that exceed its limits, including orders with more than 20 lines.
- Refuses requests it does not expect and all writes.

## Processes it handles

1. **A caller asks what tools exist.** The server returns the tool descriptions and
   the rules for their inputs and results. No Odoo access key is needed for this list.
2. **A caller reads an order.** The server asks Odoo for fixed order fields using the
   caller's key. Missing, inaccessible, non-draft and oversized orders are refused.
3. **A caller asks to replace a note.** The listed note-changing tool always refuses
   without contacting Odoo.

## How to run or test it

The tool server uses the patched Fastify HTTP server. Its request limits and
checks also run in the ordinary tests.

The server uses the shared events package to read JSON without losing number precision.

The server listens only on the local machine. Reading orders needs an Odoo address
and database; each request supplies its own access key. The ordinary tests use fake
Odoo replies and need no running Odoo service.

```sh
npm start -w apps/odoo-mcp
nice -n 10 npm test -- apps/odoo-mcp/test
```

## Folders

- [Draft sales order reader](src/README.md)
- [Tool and order read tests](test/README.md)

## Where to read more

- [Application index](../README.md)
- [README.robot.md](README.robot.md): exact settings, request rules, limits and checks.
- [Local Odoo setup](../../infra/odoo/README.md): made-up records for read tests.
