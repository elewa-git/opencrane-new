# Registered tool sources

Read the source attached to a tool server when it was added.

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
[catalogue projection](../../../../projections/main/src/mcp-catalogue.ts)
import these values directly.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-registration`.
