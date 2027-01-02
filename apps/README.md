# OpenCrane applications

[OpenCrane](../README.md) › Applications

**Handling a request to an assistant**

Send an assistant request from the website → **Check access on the server** → Run permitted work on the assistant computer

A message to an assistant passes through several programs before an answer comes back. This
folder holds those programs, including the website, the server and the assistant's computer.
Use it to find the one that handles the part you want to change.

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

When an assistant needs a model or a tool, Agent Gateway handles that call after the
required checks.

The website sends requests to the server. The server checks access before
handing work to an assistant computer. Operations workers handle jobs that
continue after the request ends.

Developers test connections against a separate
[demo tool server](../tests/fixtures/demo-mcp/README.md) to avoid contacting a supplier.

See the [project guide](../README.md) for the wider system.

### Business logic

- A message from one person to another does not need an assistant computer.

## How to run or test it

Use the package links above for individual checks. To check the types on
both sides of a website request, run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/server
nice -n 10 npm run typecheck -w apps/web
```
