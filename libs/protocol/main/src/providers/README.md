# Provider setup and replies

Check the information an administrator sees when connecting a model provider
or choosing which model an assistant uses.

## What it is responsible for

Describe what each screen needs from Server. The model table needs the
assistants using a model. Chat setup needs the saved default and the latest
position so that one administrator cannot silently overwrite another's change.

## Main files

- [Provider replies](../../../models/providers/README.md) cover connections, routing and model usage.
- [chat-default.ts](chat-default.ts) checks the default, the state of the pause
  and the [command](chat-default.types.ts) to start managed calls.
- [setup.ts](setup.ts) checks the saved revision and positions before setup sends a change.
  Its [types](setup.types.ts) come from the same validators.

## How it connects

[Server](../../../../../apps/server/src/providers/README.md) checks permission
and reads the saved provider events. [Web](../../../../../apps/web/src/app/features/models/providers/README.md)
uses these checks when reading its replies. This folder has no network connection
and holds no keys.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/*.spec.ts'
```

Check that the page shows the saved choice and refuses an incomplete reply.
