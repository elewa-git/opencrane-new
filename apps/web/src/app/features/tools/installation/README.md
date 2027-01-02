# Add an integration

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Tools](../README.md) › Add an integration

**Making an app available to assistants**

Search for an app or enter its address → **Submit it for checks** → Review the tools it shares

Before an assistant can use an outside app, OpenCrane needs to know where it is and what
tools it offers. An admin can search for the app, enter its address or submit an exact
software package for safety checks.

## What it is responsible for

- Searches the [official MCP Registry](https://modelcontextprotocol.io/registry/about) when
  an admin submits an app name. Choosing an address fills the form for review.
  Only Continue and discover tools sends it for registration.
- Offers a remote HTTPS address at `/org/integrations/new`. [MCP, the Model Context Protocol](../../../../../../../GLOSSARY.md#mcp-server-tool-server), is the standard used by these tool servers.
- Shows discovered tools, separating read-only tools from tools that change data or have unclear effects. Every tool starts unreviewed and unavailable for calls.
- Accepts a package image fixed by a SHA-256 digest, a content fingerprint that identifies one exact version, with its platform, upstream host and port.
- Shows dated package checks, refusals and expired results. An admin can check a failed read again.
  Choosing another version returns focus to its input.
- Checks encoded host names before submission and ignores status replies for an older package.

The package checks show signature and licence refusals separately from an unavailable
scanner. If a result is unavailable, the admin can check the status again.
Continue stays disabled. This screen cannot start another scan. A save whose reply is lost keeps its original request
reference for a status check before another action is offered.

## Main files

- [Setup](setup/README.md) connects the source choices and shows remote registration results.
- [Registry search](registry/README.md) lists the version and full address for each result.
- [Hosted packages](hosted/README.md) collects the image and shows its safety checks.

## How it connects

If the server shares its tools, the admin reviews them next under Tools & access.

The [installation stores](../../../../../state/tools/installation/README.md) hold the
drafts and registration results. [Protocol](../../../../../../../libs/protocol/tools/installation/README.robot.md)
checks which replies can fill in the form or confirm a saved registration.
The [shared controls](../elements/README.md) show the setup steps and access messages.
If the server shares its tools, review them under [Tools & access](../policy/README.md).
If it asks for sign-in or refuses access, the page explains which happened.
OpenCrane checks the tool list without an account.
[The server](../../../../../../server/README.md) registers and checks submissions.

### Business logic

```mermaid
flowchart TD
  decision{"Did the server share its tools?"} -->|Yes| yesPath["Review them in Tools &amp; access"]
  decision -->|No| noPath["Explain the sign-in request or refusal"]
```

- Choosing a search result only fills in the form, and the admin must continue to register
  it.
- Every discovered tool starts unreviewed and unavailable for calls.
- Package discovery is unavailable, so Continue stays disabled even when all four checks
  pass.
- After a lost reply, the original request must be checked before another action is offered.

### Not done here

Search lists public remote addresses. It cannot confirm that a server supports discovery or tool calls.
Package discovery is unavailable, so Continue stays
disabled even when its four checks pass. Saving a package gives nobody access.

Browse [all website pages and shared controls](../../../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/installation/**/*.spec.ts'
```
