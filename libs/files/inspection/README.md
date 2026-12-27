# File inspection

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › File inspection

**Uploading a file to a conversation**

Receive the uploaded file → **Check its real format** → Ask for a virus scan

## What this is

A file named as a report can contain something quite different. File inspection looks at the
contents and checks whether they agree with the name. It does this before the virus scan, so
an unsuitable file is stopped early with a safe reason.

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

### Business logic

```mermaid
flowchart TD
  decision{"Do the contents pass inspection?"} -->|Yes| yesPath["Continue to the virus scan"]
  decision -->|No| noPath["Refuse with a safe reason"]
```

- The same checks cover member uploads, screenshots and assistant files.
- A document containing a macro is refused before any bytes reach the scanner or storage,
  and the reason can be recorded.
- An unrecognised error becomes a general invalid file refusal, so the member sees a safe
  message without internal details.

<details>
<summary>Technical details</summary>

Identify uploaded file contents and report a safe reason when inspection fails.
A filename can hide a different format. This [Files](../README.md) package
checks the bytes before Submission asks for a virus scan.

</details>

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
