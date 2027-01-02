# Hosted admission contract

## Caller restrictions

Use these subpaths of `@opencrane/tools-hosted-admission`.

| Module | Caller and operation |
| --- | --- |
| [`/reader`](src/hosted-image-reader.ts) | Read the decision or current scan attempt. Fold existing rows when the caller already has them. |
| [`/request`](src/hosted-request.ts) | Check a retry for the member on Server and confirm the saved command. |
| [`/scan`](src/image-scan.ts) | Let the private worker claim one scan and the Ops writer prepare a checked result. |
| [`/types`](src/hosted-admission.types.ts) | Describe submitted checks and proof for the Ops writer. |

Only the reader, retry command and scan module can import
[the private history](src/hosted-admission.ts). Its stream read has a ten second
deadline. Keep the read before the short check of the member’s authority.
The [import rules](../../../../.dependency-cruiser.cjs) restrict scan access.

## Evidence and expiry

The claim binds the silo, server, attempt, image digest and platform. Only a
fresh conditional append with the caller’s own claimant id allows a scan.
A duplicate or uncertain claim cannot start another one. The
[Ops writer](../../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
requires the original proof and checks it again before writing the result.
Require an unexpired decision for the same installation. The
[database lifetime](../../images/contracts/README.md) limits the validity
of a scan even if the receipt has a later expiry.

## Verification

Run `nice -n 10 npm run lint:deps` for the actual imports.
[Dependency examples](../../../../scripts/dependency-graph.test.mjs) check
both allowed and forbidden readers. The
[boundary tests](../registration/test/hosted-admission-boundary.test.ts)
also check package resolution from Server.
