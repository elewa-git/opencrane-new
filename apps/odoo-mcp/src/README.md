# Odoo draft sales order reader

This standalone server lets a caller inspect a draft sales order with the
Odoo access key supplied for that request.

## What it is responsible for

It describes the tools without contacting Odoo. A read checks the order and
its lines before returning them. The proposed note change has a description
only. The server never writes the note.

## Main files

- [main.ts](main.ts) starts the standalone service.
- [server.ts](server.ts) handles incoming requests.
- [tools.ts](tools.ts) describes the available actions.
- [odoo.ts](odoo.ts) talks to Odoo and checks the returned data.

## How it connects

Odoo decides which records the supplied account can read. The
[Odoo package](../README.md) describes the limits of this prototype. Its
[tests](../test/README.md) exercise it independently of the OpenCrane server.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/odoo-mcp
```
