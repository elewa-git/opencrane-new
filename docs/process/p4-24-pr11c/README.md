# Checking a company account for one routine call

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Checking a company account for one routine call

**Letting a routine use a company account**

Choose a verified company account → **Match it to the saved run** → Record one audit

A routine may need a company account to use an outside tool. This record covers a check that
links one saved run to an account chosen for it, without reading private account material.
The server does not call this path yet, and synthetic test verification cannot qualify a
live company call.

The private models library compares the saved run, the chosen account and the current
published tool before it accepts a match.

The private models library can match a saved routine run to an explicitly chosen,
verified company account. It checks that the current published tool remains a free
Allow call, then records one audit. It reads no private account material.

The server has no caller for this path. A saved company connection alone does not
verify the upstream account. The recording tests use synthetic verification and
cannot qualify a live company call.

The [contract and own checks](README.robot.md) give the precise limits.
