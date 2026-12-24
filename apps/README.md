# OpenCrane applications

Start here to find the program that handles a request, runs an assistant or
keeps an installation up to date.

## What it is responsible for

Each application owns its entry points and the way it connects to the outside
world. Put a rule that several programs must apply in its owning
[library](../libs/README.md) so the programs agree on the outcome.

## Main files

| Application | Start here when you need to… |
| --- | --- |
| [Website](web/README.md) | Change a page or the journey between pages. |
| [Server](server/README.md) | Check who can make a request or how a change is recorded. |
| [Admin API](admin-api/README.md) | Follow the separate listener for model, tool and website permissions. |
| [Agent Gateway](agent-gateway/README.md) | Follow a permitted connection from a computer to an outside site. |
| [Approver](approver/README.md) | Trace a private permission request from Agent Gateway. |
| [Budget](budget/README.md) | See how one writer starts and keeps the right to record spending. |
| [Assistant computer](computer/README.md) | Follow the work inside a person's private computer. |
| [Operations](ops/README.md) | Trace background work or rebuild a view of saved events. |

## How it connects

The website sends requests to the server. The server checks access before
handing work to an assistant computer. Operations workers handle jobs that
continue after the request ends.

Developers test connections against a separate
[demo tool server](../tests/fixtures/demo-mcp/README.md) to avoid contacting a supplier.

See the [project guide](../README.md) for the wider system.

## How to run or test it

Use the package links above for individual checks. To check the types on
both sides of a website request, run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/server
nice -n 10 npm run typecheck -w apps/web
```
