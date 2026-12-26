# Local website proxy

Let a local browser use the same address for Angular and Server during development.

## What it is responsible for

Forward requests for the public API, sign-in and live updates to the local Server.
The deployed website uses the routes provided by its own installation.

## Main files

[Proxy settings](proxy.conf.json) identify the paths and the local destination.

## How it connects

The [development command](../package.json) supplies these settings to Angular.
The [Server proxy test](../../server/test/computers/viewing/delivery/live-view-proxy.test.ts) reads the same
routes and redirects them to a temporary backend.

## How to run or test it

Run the proxy checks from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/viewing/delivery/live-view-proxy.test.ts
```
