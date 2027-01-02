# Private file tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Private files](../README.md) › Private file tests

**Connecting a model provider**

Save a complete file → **Retry with another writer** → Confirm the first copy remains

A repeated save must leave the first complete private file untouched. These tests retry
after a finished write and also let a second writer finish first. A failure could mean that
a saved key can be replaced, or that an unsafe reference can point outside its directory.

## What it is responsible for

Cover a completed write followed by a retry and a second writer that finishes first.
Check existing filenames and refuse a reference that could point outside the directory.

## Main files

[Provider file tests](provider-secrets.test.ts) control when each writer finishes.

## How it connects

Developers run these checks against the file store with temporary directories and synthetic
values, so they need no Kubernetes access.

Use temporary directories and synthetic values with the
[file store](../src/provider-secrets.ts). These tests need no Kubernetes access.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
