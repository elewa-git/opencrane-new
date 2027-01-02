# Event history reads

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Event Store](../README.md) › Event history reads

**Finding recorded facts before a decision or reply**

A caller needs a fact from the event log → **These libraries read one event or summarise a history** → The caller uses the result in its own task

The event log is the authoritative record, so a decision based on the wrong event or a partial
history could affect someone's chat, routine or access.

## Where it fits

Chat reports use both a single-event read and a history summary. The recorded facts come back
to the reporting code, which uses them in its own work.

## Packages

- [Single event reads](positions/README.md)
- [History summaries](summary/README.md)
