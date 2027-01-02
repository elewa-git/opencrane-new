# Gateway tool settings

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Gateway tool settings

**Bringing reviewed tool connections into the live gateway**

A tool connection change is reviewed and saved → **Gateway settings are prepared and their delivery is checked** → Tool dispatch uses the confirmed route

Members rely on the gateway using the settings that were reviewed. A stale route could send a
tool request using settings that have since been replaced.

## Where it fits

Tool catalogue code uses this area to prepare gateway settings, and tool dispatch code uses it
to check a published route. The results help callers decide whether those settings are still
current.

## Packages

- [Prepare and confirm gateway tool settings](publication/README.md)
- [Gateway tool settings](configuration/README.md)
- [Gateway route delivery](delivery/README.md)
