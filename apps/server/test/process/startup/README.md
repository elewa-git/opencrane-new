# Server startup

Check the configuration that reaches a public request handler when Server starts.

## What it is responsible for

Run the production entry point with local stand-ins for external services. Check which
resources it gives a route before the first request.

## Main files

- [The waiting call test](main-retained-call.test.ts) checks that an approval route can ask
  the original Computer whether a call is still waiting.

## How it connects

[Server startup](../../../src/main.ts) gives the [Computer bridge](../../../src/chat/bridge/README.md)
and the [public routes](../../../src/server.ts) a shared set of chat options. The test
checks that the reader installed by the bridge reaches the routes.

## How to run or test it

Run from the repository root. No Kubernetes cluster or sign-in provider is required.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/startup
```
