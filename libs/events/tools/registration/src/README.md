# Registered tool sources

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool server registration](../README.md) › Registered tool sources

**Adding a tool server to an organisation**

Member registers a server → **Check its address or image** → List it in the catalogue

An organisation can add a tool server by giving a remote address or an image to install. The
recorded source says which kind of server it is, so OpenCrane knows how to check the address
or image. These files keep the source names the same in the event log and the catalogue.

## What it is responsible for

Keep the source names used in the event log and catalogue in agreement.

## Main files

[source.types.ts](source.types.ts) lists the saved values and derives their type.
[locators.ts](locators.ts) checks the address or image associated with that source.
[platform.ts](platform.ts) checks the Linux image architecture for installation, scanning and discovery.
[installation.ts](installation.ts) checks the first attempt to install a hosted image.
[server.ts](server.ts) checks the settings for the recorded source and ties an installation
to the member who registered the server. It also checks the stream for each
later change to that server.

## How it connects

The [registration checks](server.ts) and
[catalogue projection](../../../../projections/tools/register/src/mcp-catalogue.ts)
import these values directly.

### Business logic

- The address or image must suit the source recorded for the server.
- A hosted image also has its Linux architecture checked for installation, scanning and
  discovery.
- An installation is tied to the member who registered the server, and each later change
  must belong to that server's stream.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-registration`.
