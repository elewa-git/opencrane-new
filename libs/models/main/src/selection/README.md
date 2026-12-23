# Model selection

Find which model a chat turn should use before the assistant starts work.

## What it is responsible for

Keep the task's built-in choice separate from an admin's saved provider
settings. Preserve a saved pause when the installation repeats its setup.

## Main files

- [routing.ts](../routing.ts) supplies the built-in model and request limits for a task.
- [Providers](providers/README.md) explains how an admin picks a model or reviews a replacement.

## How it connects

The [server](../../../../../apps/server/src/chat/turn-credentials.ts) uses the task
choice when the turn has no model binding. [Provider admission](../admission/providers/README.md)
checks which saved settings can apply. A choice alone grants no permission to send.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/routing.test.ts` from the repository
root. The test checks the task choices without contacting a provider.
