# Assistant computer tests

These checks follow work from the computer's connection to the server through
a Codex session, including what happens when a turn stops early.

## What it is responsible for

The TypeScript tests exercise individual decisions such as which parts of a
command may appear in chat. The image tests also check the desktop, processes
and file permissions inside a running container.

## Main files

- [web-fetch.test.ts](web-fetch.test.ts) checks redirects, refusals and cancellation.
- [json.test.ts](json.test.ts) checks missing fields, nested messages and malformed JSON.
- [command-redaction.test.ts](command-redaction.test.ts) checks command labels for sensitive values.
- [approval-holds.test.ts](approval-holds.test.ts) checks how Codex pauses a request for approval.
- [personal-model.test.ts](personal-model.test.ts) checks the proxy's two model routes and a lost connection.
- [assistant-session.test.ts](assistant-session.test.ts) checks what the instructions retain.
- [codex-mcp-resume.mjs](qualification/codex/codex-mcp-resume.mjs) checks chat history and tool changes with Codex.
- [Image checks](qualification/README.md) exercise signed grants and private compaction.
- [run.mjs](run.mjs) runs the image checks.
- [Fixtures](fixtures/README.md) supply captured inputs and [support](support/README.md) supplies test helpers.

## How it connects

The [computer implementation](../src/README.md) handles real turns. These
tests control the inputs. See the [computer guide](../README.md) for the
Docker image prerequisites.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/command-redaction.test.ts
```

Once the image is available, run `nice -n 10 npm run test:image -w apps/computer`
from the same directory.
