# Local website proxy

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Web](../README.md) › Local website proxy

**Developing the website locally**

Start the local Server → **Forward website requests to it** → Try sign-in and chat in the browser

A developer changing the website needs its pages and the Server to work together on one
machine. This proxy lets the browser use a single address for both. It forwards public API
requests, sign-in and live updates to the local Server.

## What it is responsible for

Forward requests for the public API, sign-in and live updates to the local Server.
The deployed website uses the routes provided by its own installation.

## Main files

[Proxy settings](proxy.conf.json) identify the paths and the local destination.

## How it connects

The development command gives these settings to Angular, and the Server proxy test sends the
same routes to a temporary backend.

The [development command](../package.json) supplies these settings to Angular.
The [Server proxy test](../../server/test/computers/viewing/delivery/live-view-proxy.test.ts) reads the same
routes and redirects them to a temporary backend.

### Business logic

- The proxy is for local development, because a deployed website uses the routes provided by
  its own installation.

## How to run or test it

Run the proxy checks from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/viewing/delivery/live-view-proxy.test.ts
```
