# File scanning

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › File scanning

**Uploading a file to a conversation**

Check the file format → **Scan for viruses** → Recheck access and save

## What this is

An uploaded report could carry malware even when its format looks right. File scanning sends
the contents to a virus checker and checks that the reply belongs to that exact file. The
result also shows whether the virus list was overdue, because a file with no malware found
may then need a warning.

## Where it fits

[Server](../../../apps/server/src/main.ts) supplies this client to the upload handler.
The [installer](../../../infra/package/upgrade-recovery-files-effects.ts) and the
[development stack](../../../infra/dev-stack/scanner-settings.ts) can check the
same service without loading chat commands. [Submission](../submission/README.md)
waits for the scanner, checks access
again and asks for the final verdict. The result uses the same values as
[File events](../../events/files/README.md) so replay preserves the original warning.

```mermaid
flowchart LR
  server["Server<br/>upload route"] -.->|supplies| scan["Scanning<br/>HTTPS client"]
  probe["Installer<br/>readiness check"] -.->|imports| scan
  upload["Submission<br/>upload check"] -->|asks for a verdict| scan
  scan -.->|uses recorded values| events["File events<br/>scan results"]
  scan -.->|signs request| auth["Auth<br/>short-lived token"]
  scan -->|sends file bytes| clam["ClamAV<br/>virus check"]
```

### Business logic

- If no malware is found in a member's file but the virus list is overdue, the saved
  attachment can carry a warning.
- The reply must match the request and the file, including its size and the digest that
  identifies its contents.

<details>
<summary>Technical details</summary>

Check an upload against an approved virus list and verify that the reply matches the file.
A clean file can still need a warning when the scanner used an old virus list.
The [Files domain](../README.md) needs to keep that result separate from an infection.

</details>

## What it is responsible for

- Send the bytes over HTTPS with a short-lived token tied to one upload.
- Match the reply to the request, silo, file, digest and byte count.
- Check the approved virus list and expiry again after the caller rechecks access.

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

- [Source guide](src/README.md) locates the client and its result type.
- [Scan contracts](README.robot.md) explain when a verdict is final.
- [Upload workflow](../submission/README.md) explains how the file is saved.
