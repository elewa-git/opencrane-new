# Website and browser tests

These tests check how the website behaves across pages and how the browser
loads shared files such as the tab icon.

## What it is responsible for

Exercise journeys that need a browser, check the shared theme and public
assets, and provide entry points for rendering individual browser scenarios.
Individual Angular components keep their specs alongside the component.

## Main files

- [Dev server checks](dev-server-config.test.ts) keep local workspace packages
  out of Vite’s dependency cache when a developer edits their source.
- [Conversation tests](conversations/README.md) check transcript replay, workspace
  commands, chat in Chromium and who can read a private reply.
  Server recovery tests [replay the conversation](conversations/replay-conversation.ts)
  through the same code that builds the transcript for Web.
- [Diagram frame checks](mermaid-renderer.test.ts) run the public script with a test
  parent window. They check who can request a drawing and what it sends back on refusal.
- [favicon.test.ts](favicon.test.ts) and [theme.test.ts](theme.test.ts) check shared visual assets.
- [Standalone browser pages](pages/README.md) start the viewer and drawer controls
  separately from the main website.
- [People](people/README.md) checks keyboard focus when a review closes.
- [Support](support/README.md) supplies controlled replies and workspace setup.

## How it connects

The [pages](../src/app/README.md) own the interaction. The
[website guide](../README.md) explains how to build the application for a
browser test.

## How to run or test it

For a check that does not require a running server, use the icon test.

From the repository root, run

```sh
nice -n 10 npx vitest run apps/web/test/favicon.test.ts
```
