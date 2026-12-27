# Private file tests

Check that a retry cannot replace the first complete file.

## What it is responsible for

Cover a completed write followed by a retry and a second writer that finishes first.
Check existing filenames and refuse a reference that could point outside the directory.

## Main files

[Provider file tests](provider-secrets.test.ts) control when each writer finishes.

## How it connects

Use temporary directories and synthetic values with the
[file store](../src/provider-secrets.ts). These tests need no Kubernetes access.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
