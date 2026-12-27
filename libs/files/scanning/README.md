# File scanning

## What this is

Describe the virus scan result that the upload handler can accept for a file.
A clean file can still need a warning when the scanner used an old virus list.
The [Files domain](../README.md) needs to keep that result separate from an infection.

## Where it fits

[Submission](../submission/README.md) waits for the scanner, checks access
again and asks for the final verdict. The result uses the same values as
[File events](../../events/files/README.md) so replay preserves the original warning.

```mermaid
flowchart LR
  scanner["Scanner client<br/>verified reply"] -.->|returns| scanning["Scanning<br/>verdict"]
  upload["Submission<br/>upload check"] -.->|accepts| scanning
  scanning -.->|uses recorded values| events["File events<br/>scan results"]
  scanner -->|sends file bytes| clam["ClamAV<br/>virus check"]
```

## What it is responsible for

Keep the type of a checked scan result in one place. The caller decides
whether a warning is acceptable for a member upload or a screenshot.

## Processes it handles

1. **A report is clean.** The scanner supplies the result that allows
   Submission to continue checking the upload.
2. **The list is overdue.** The verdict distinguishes an old list from
   a current one. A member can see a warning on the saved attachment.
3. **Malware is found.** The result stays infected regardless of list age.

## How to run or test it

Run from the repository root. The scanner tests use a local HTTPS service.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-scanning
nice -n 10 npx vitest run scripts/upload-scanner.test.mjs
```

Use a recorded value when reading a verdict.

```ts
import { FileScanResult } from '@opencrane/events-files/names';
import type { ScanVerdict } from '@opencrane/files-scanning/types';

const result: ScanVerdict = FileScanResult.Clean;
```

## Where to read more

- [Source guide](src/README.md) locates the result type.
- [Scan contracts](README.robot.md) explain when a verdict is final.
- [Upload workflow](../submission/README.md) explains how the file is saved.
