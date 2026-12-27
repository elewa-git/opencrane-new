# Audit history

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Audit history

**Reviewing what people, agents and services did**

Events are saved in the authoritative log → **Audit libraries turn permitted fields into linked history entries** → A viewer reads an entry with its evidence

Administrators and operators need to trace an action to its result without seeing private
content. Because the history is built from saved events, it can be rebuilt when needed.

## Where it fits

The server's audit routes read the history, while the operations app selects the projection and
can replay it. Viewers receive filtered entries and supporting evidence.

## Packages

- [Audit history entries](history/README.md)
- [Audit outcomes](outcomes/README.md)
- [Audit links](links/README.md)
