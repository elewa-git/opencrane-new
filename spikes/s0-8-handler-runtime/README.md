# Background work

[OpenCrane](../../README.md) › [Spikes](../README.md) › Background work

**Choosing how background work runs**

An event creates follow-up work → **Compare tools that run the work** → Record the provisional choice

Some work happens after an event, so OpenCrane needs a tool that picks up those jobs and
runs them. This early experiment compared several job runners for that purpose. It led to
pg-boss being chosen provisionally.

Maintainers can use this record to see how the background work decision was reached, and
current code reads no files from this folder.

This experiment compared job runners for work that happens after an event.
The result is recorded in [the background work decision](../../docs/adr/0004-handler-runtime.md).
Current code does not read files from this folder.
See [the experiment record](README.robot.md).
