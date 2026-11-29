# Web access settings

This folder lets owners and admins choose which domains assistants may fetch
through the organisation’s gateway. A blank list allows every domain.

## What it is responsible for

- Read the organisation’s current saved domain list.
- Check the caller’s admin rights before reading or saving settings.
- Save one event when the list changes and reject an edit based on an old version.
- Return the saved result when the latest command is repeated with the same fields.

## Main files

| File | What it does |
| --- | --- |
| [domains.ts](domains.ts) | Checks admin access, reads the list and saves changes. |

## How it connects

[Models](../models/README.md) registers the organisation requests.
The [models library](../../../../libs/models/README.md) checks access and uses the
saved list when the gateway admits a web connection. Settings are events in the
[event log](../../../../GLOSSARY.md#event-log-event-store). Reading or replaying
settings never opens a connection.
