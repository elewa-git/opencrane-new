# Codex protocol checks

Capture how the installed client loads tools and asks for permission.

## What it is responsible for

Use a local provider to exercise thread reloads, tool discovery and approval requests.
Keep the observed messages separate from the checks on a saved capture.

## Main files

- [codex-mcp-resume.mjs](codex-mcp-resume.mjs) checks tool changes across native threads using a
  local provider.
- [codex-mcp-wire.mjs](codex-mcp-wire.mjs) runs the packaged MCP protocol checks without an
  external model.
- [codex-native-ancestry.mjs](codex-native-ancestry.mjs) records how Codex launches an offline
  command.
- [codex-on-request.mjs](codex-on-request.mjs) captures requests for approval from Codex through
  the local test gateway.
- [codex-on-request-proof.mjs](codex-on-request-proof.mjs) refuses an incomplete record of
  requests for approval.

## How it connects

The [build script](../../../build.sh) mounts the test directory in the Computer image.
The [fixtures](../../fixtures/README.md) hold the observed exchanges.

## How to run or test it

Run `nice -n 10 node apps/computer/test/qualification/codex/codex-on-request-proof.mjs`
to inspect the saved thread. A missing observation reports `NOT RUN` and prevents a pass.
