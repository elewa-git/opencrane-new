# Assistant computer tests

These checks follow work from the computer's connection to the server through
a Codex session, including what happens when a turn stops early.

## What it is responsible for

The TypeScript tests exercise individual decisions such as which parts of a
command may appear in chat. The image tests also check the desktop, processes
and file permissions inside a running container.

## Main files

- [Approval holds](approvals/README.md)
- [Bridge connections](bridge/README.md)
- [Computer installation](installation/README.md)
- [Assistant sessions](sessions/README.md)
- [Command privacy](commands/README.md)
- [Desktop isolation](desktop/README.md)
- [Gateway access](gateway/README.md)
- [Process isolation](isolation/README.md)
- [Personal Memory](memory/README.md)
- [Recall preparation](recall/README.md)
- [Private session lifecycle](private/README.md)
- [Process supervision](supervision/README.md)
- [Terminal output](terminal/README.md)
- [Conversation threads](threads/README.md)
- [Assistant turns](turns/README.md)
- [Web access](web/README.md)
- [Worker execution](workers/README.md)
- [Workspace output](output/README.md)
- [Bridge fixtures](support/bridge/README.md) connect Server tests to the real Computer channel.
- [Licence checks](licences.sh) verify installed dependencies against the reviewed licences.
- [The image check](contents.py) compares installed files with the reviewed source.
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
nice -n 10 npx vitest run apps/computer/test/commands/command-redaction.test.ts
```

Once the image is available, run `nice -n 10 npm run test:image -w apps/computer`
from the same directory.
