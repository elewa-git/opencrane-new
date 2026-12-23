# Tools source

This folder contains the shared operations for discovering and preparing tools.

## What it is responsible for

Expose catalogue and account operations to the server and background workers.

## Main files

- [index.ts](index.ts) lists the public exports.
- [Catalogue](catalogue/README.md) checks discovery replies and saved publications.
- [Accounts](accounts/README.md) prepares personal tool access.

## How it connects

Callers import `@opencrane/tools`. Models supplies the network and gateway operations.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
