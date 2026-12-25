# Streaming a model reply

Check how the Computer handles a reply while the model is still writing.

## What it is responsible for

A complete reply should finish cleanly. If the connection ends too soon the
caller must see the interruption. A grant must match the actual conversation
before a model request can start.

## Main files

[Bridge proxy tests](bridge-proxy.test.ts) send real HTTP requests through
the local proxy and vary the response, thread and grant.

## How it connects

The [Computer gateway](../../../src/gateway/README.md) receives calls from
Codex. The access check uses NATS and a temporary OpenFGA service to exercise
the decision against real permissions.

## How to run or test it

With Docker and the repository's NATS binary available, run
`nice -n 10 npx vitest run apps/computer/test/gateway/streaming/`.
