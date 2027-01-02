# Earlier upload scanner

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [File and image part scanner](../README.md) › Earlier upload scanner

**Studying the earlier upload scanner**

Read the earlier scanner → **Compare how it judged files** → Open the current scanner guide

OpenCrane had an earlier upload scanner, and its code is kept here with the original
licence. Developers can see how it ran a virus check, stopped a slow or cancelled scan and
read the answer. Uploads today go through a separate scanning service.

## What it is responsible for

- Keeps the earlier scanner code with its original licence notice.
- Shows how the earlier scanner ran a file check without a command shell.
- Shows how it stopped a scan after a time limit or cancellation.
- Treats only the scanner's explicit clean result as permission to accept a file.

## Main files

| File | What it does |
| --- | --- |
| `clamscan.ts` | Runs the earlier command-line scanner and reads its result. |
| `LICENCE` | Keeps the original open-source licence notice with the copied code. |

## How it connects

Developers read this copy as a reference, and the current server does not import it.

The [upload scanner package](../README.md) runs
[ClamAV](../../../GLOSSARY.md#clamav-virus-scanner), a virus scanner.
The current [server scanner](../../../libs/files/scanning/src/scanner.ts) sends file
contents to that running service. It does not import this reference code.

```mermaid
flowchart LR
  scanner["Upload scanner package"] --> upstream["upstream<br/>earlier scanner"]
  scanner --> image["Dockerfile and settings<br/>current scanner service"]
```

### Business logic

- The earlier scanner accepted a file only after an explicit clean result.

### Scope

This folder does not build the running scanner or supply its virus list.

## How to run or test it

This reference copy has no standalone service. Check the syntax of the copied TypeScript with Node
22 or later. The [scanner guide](../README.md) covers the running service. Run this from the
repository root.

```sh
node --experimental-strip-types --check infra/clamav/upstream/clamscan.ts
```
