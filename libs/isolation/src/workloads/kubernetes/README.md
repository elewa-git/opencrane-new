# Kubernetes client

The client calls `kubectl` to manage assistant computers in a named Kubernetes
namespace. It checks that a Pod belongs to the expected computer before sending
a short-lived credential.

## What it is responsible for

Claim a computer, check when it is ready and change its running mode.
Before replacing a suspended computer's template, check that it owns its home
volume so its files stay with it.

## Main files

- [kubernetes.ts](kubernetes.ts) contains the client and the ownership checks.
- [kubernetes-field.ts](kubernetes-field.ts) reads nested fields in replies
  about computers and hosted tools.

## How it connects

The [workload callers](../README.md) import these operations through
[Isolation](../../index.ts). The workers decide when a computer should run.
The client carries out that decision in Kubernetes.

## How to run or test it

Run the worker tests with a local stand-in for `kubectl` from the repository root.

```sh
nice -n 10 npx vitest run apps/ops/test/kubernetes.test.ts
```
