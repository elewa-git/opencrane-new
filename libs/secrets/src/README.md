# Secrets source

This folder provides the shared entry point for private credential storage.

## What it is responsible for

Expose the operations that the server, Models and background workers use.

## Main files

- [index.ts](index.ts) lists the public operations and types.
- [custody](custody/README.md) stores keys and records the identity of each private copy.

## How it connects

Callers import from `@opencrane/secrets`. They decide who may use a credential.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
