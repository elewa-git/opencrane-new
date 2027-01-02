# Integration tests

[OpenCrane](../../README.md) › [Tests](../README.md) › Integration tests

Change code that several parts rely on → **Check that the parts still work together** → Fix any failure before review

Some faults only appear when several parts of OpenCrane work together, such as a write that
must survive the loss of a cluster leader. These tests look for those faults before a change is
accepted, so a reader can see which shared behaviour a change might affect.

## Where it fits

Developers run one group at a time or use the root Vitest run for every suite, and a failure
shows which behaviour to investigate.

## Main files

- [Event Store](event-store/README.md) — Writes, retries, recovery, backups and the loss of a cluster leader or quorum
- [Authz](authz/README.md) — Permission changes, replay order and routine behaviour while routine scheduling is parked
- [Handlers](handlers/README.md) — Queuing work, retrying failed dispatch, readiness and polling
- [Models](models/README.md) — Account access, provider and tool calls, permissions, budgets, delivery, recovery, usage and refusals
- [Memory](memory/README.md) — Recovery of older memory events, deletion markers, repeated replay and restore refusals
