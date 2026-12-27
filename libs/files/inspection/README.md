# File inspection

## What this is

Identify uploaded file contents and report a safe reason when inspection fails.
A filename can hide a different format. This [Files](../README.md) package
checks the bytes before Submission asks for a virus scan.

## Where it fits

[Server](../../../apps/server/src/files/inspection/README.md) runs the parser
inside a worker with a time limit and a memory limit. Only that worker loads
the readers for Office documents, images and text. The upload handler can
read a refusal without importing them.

```mermaid
flowchart LR
  server["apps/server<br/>upload handler"] -->|starts| worker["Server worker<br/>one file"]
  worker -.->|imports| format["Inspection<br/>file parsers"]
  format -.->|reports a code| reasons["Inspection<br/>refusals"]
  worker -->|media type or refusal| server
  submission["Submission<br/>upload checks"] -.->|reads a code| reasons
```

## What it is responsible for

- Check the name and contents of an upload, a screenshot or an assistant file.
- Count expanded bytes and parts across an Office document and embedded workbooks.
- Give the caller a fixed refusal reason without exposing parser messages.

## Processes it handles

1. **A member uploads a report.** The worker checks that the contents agree
   with the extension. It returns the media type so the upload can proceed.
2. **A document contains a macro.** The reader refuses the file. Submission
   can record the reason before any bytes reach the scanner or storage.
3. **An unexpected error reaches Server.** An unrecognised reason becomes
   `invalid_file`. The member sees a safe message.

## How to run or test it

Run from the repository root. The worker tests exercise the same thread
that checks a member's upload.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-inspection
nice -n 10 npx vitest run apps/server/test/inspection
```

Use the refusal module to read the code that survives the worker boundary.

```ts
import { InspectionRefusal, inspectionReason } from '@opencrane/files-inspection/refusal';

const failure = new InspectionRefusal('macros');
const reason = inspectionReason(failure);
```

## Where to read more

- [Source guide](src/README.md) locates the two worker contracts.
- [Inspection limits](README.robot.md) document the time and memory budgets.
- [Upload workflow](../submission/README.md) explains how a checked file reaches storage.
