# Add an integration

This folder shows the Add an integration page. Admins can search for an app, enter a tool server address or submit an exact software package for safety checks before it can run.

## What it is responsible for

- Searches the [official MCP Registry](https://modelcontextprotocol.io/registry/about) when
  an admin submits an app name. Choosing an address fills the form for review.
  Only Continue and discover tools sends it for registration.
- Offers a remote HTTPS address at `/org/integrations/new`. [MCP, the Model Context Protocol](../../../../../../../GLOSSARY.md#mcp-server-tool-server), is the standard used by these tool servers.
- Shows discovered tools, separating read-only tools from tools that change data or have unclear effects. Every tool starts unreviewed and unavailable for calls.
- Accepts a package image fixed by a SHA-256 digest, a content fingerprint that identifies one exact version, with its platform, upstream host and port.
- Shows dated package checks, refusals and expired results. Failed reads can be checked again; choosing another version returns focus to its input.
- Checks encoded host names before submission and ignores status replies for an older package.

The package checks show signature and licence refusals separately from an unavailable
scanner. An unavailable result offers another status read and keeps Continue disabled;
it cannot start a new scan here. A save whose reply is lost keeps its original request
reference for a status check before another action is offered.

## Main files

| File | What it does |
| --- | --- |
| `registry-search.component.*` | Search by name and show the listed version and full address. |
| `mcp-install.component.*` | Draw the source choices and show remote registration and discovery results. |
| `hosted-install.component.*` | Pass on the chosen package and display its admission checks. |

## How it connects

The [installation stores](../../../../../state/tools/installation/README.md) hold the
drafts and registration results. [Protocol](../../../../../../../libs/protocol/tools/installation/README.robot.md)
checks which replies can fill in the form or confirm a saved registration.
The [shared controls](../elements/README.md) show the setup steps and access messages.
If the server shares its tools, review them under [Tools & access](../policy/README.md).
If it asks for sign-in or refuses access, the page explains which happened.
OpenCrane checks the tool list without an account.
[The server](../../../../../../server/README.md) registers and checks submissions.

### Not done here

Search lists public remote addresses. It cannot confirm that a server supports discovery or tool calls.
Package discovery is unavailable, so Continue stays
disabled even when its four checks pass. Saving a package gives nobody access.

Browse [all website pages and shared controls](../../../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/installation/*.spec.ts'
```
