# Files

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Files

**Sharing files in a conversation**

Attach a file → **Check and scan it** → Open it in chat

People attach documents and images so others in the chat, including an assistant, can use
them. This part checks each file's contents, scans it for viruses and stores it before
sharing it with people who have access.

## What it is responsible for

- Checks the signed-in member, current conversation access and the website making a write.
- Reads upload permission from the shared session settings in the events library.
- Scans and saves computer screenshots for current readers of an open chat.
- Checks file names and supported document, image and text formats against their contents.
- Accepts well-formed SVG as an image, including files with an XML declaration.
  It refuses document type and entity declarations.
- Runs document inspection separately with time and memory limits, so an unsafe file cannot stall the server.
- Scans bytes before saving them in [MinIO](../../../../GLOSSARY.md#minio-file-storage), the file store.
- Saves upload or rejection records, and recognises a repeated upload without saving it twice.
- Lists and serves files only within the person's current conversation access.
- Keeps saved files readable with the same access after a conversation closes.
- Serves SVG through the same access check with a strict sandbox and content type header.
- Sends clean files to the assistant's computer and waits for its confirmation before that chat's next turn.

Office files can include chart workbooks, printer settings and web or email links.
Embedded workbooks receive the same checks and share the upload limits. Macros,
other embedded files and links that load outside content remain refused. Each
inspection refusal has a fixed reason code. The response and request log carry
that code without file names, document part names or parser details.

A file waits in server memory while [ClamAV](../../../../GLOSSARY.md#clamav-virus-scanner) scans it. An overdue virus list adds a warning to a member's attachment if the scan finds no malware. A detection or a failed check still stops the upload. File access follows the latest join, so a later participant cannot fetch older attachments. A later invitation alone does not undo a saved removal. Replies tell browsers and caches not to store private results.

A local test can start the reviewed scanner service and send clean and virus test
bytes through this same upload path. It requires a fresh, separately approved
scanner database and never saves the test file contents.
The server checks each scanner reply against the approved virus lists. It reads
the approval again after checking access and before storing the file. During a
scanner replacement, it can accept a valid reply from either approved list.
Screenshots and assistant publications still need an up-to-date list.

File lists use the saved read tables before checking newer events. They return a waiting response while the file table catches up with a saved upload. The website checks again before showing the upload as Ready. Other chat activity does not hold up the list, and old messages do not need to be replayed.

[Delivery](delivery.ts) sends the [shared transfer messages](../../../../libs/events/files/src/file-delivery.ts)
one 64 KiB block at a time. It waits for the computer to
confirm the file id and digest. The computer can keep a copy the member has
edited. If the transfer fails, a late reply cannot restart it. Reconnecting
can try delivery again. The chat can still stop work for a spending limit
or check approvals while it waits for the receipt. When the server records a
request to take control of the computer, the current file can finish.
Other files wait.

Storage requests have a time limit. Backup callers can cancel an active request,
including one waiting for headers. Every reply except an expected file download has a size
limit before the storage library reads it, including unexpected success replies,
so a broken endpoint cannot keep filling memory. Refused requests close their connections.

For files an assistant creates, Server records the list for the turn before
requesting any bytes from the computer. [File submission](../../../../libs/files/submission/src/assistant-file.ts)
checks each file against the list. Server records the download link or a
reason the file could not be shared.

## Main files

| File | What it does |
| --- | --- |
| [routes.ts](routes.ts), [commands.ts](../../../../libs/files/submission/src/commands.ts) | Handle uploads, file access and saved records. |
| [File lists](../../../../libs/files/delivery/src/list.ts) | Checks visible uploads and matches a path to the saved file. |
| [Submission](../../../../libs/files/submission/src/upload.ts) | Checks retries, scans the bytes and saves a clean upload. |
| [Storage](../../../../libs/files/storage/src/README.md) | Connects to file storage with short-lived credentials. |
| [artifacts.ts](artifacts.ts) | Retrieves assistant files and records the list and each result in the chat. |
| [Inspection](inspection/README.md) | Give uploads and assistant files the same document checks. |
| [Delivery](delivery.ts) and [file messages](delivery.types.ts) | Send file bytes and check the computer's receipt. |

[Route options](routes.types.ts) give Server the chat and storage access needed
to register the routes. Submission receives only the operations it needs to save files.

## How it connects

Chat uses the saved files for messages and sends clean ones to the assistant's computer
before its next turn.

The [server](../../README.md) registers file requests. [Members](../members/README.md) and [chat](../chat/README.md) check access. Chat manages computer delivery; [computers](../computers/README.md) sends screenshots through these same upload checks. The [scanner service](../../../../infra/clamav/README.md) runs separately.

```mermaid
flowchart LR
  server[Server] --> files[Files]
  chat[Chat] -->|current access| files
  files -->|reads upload permission| events[Events and session settings]
  files -.-> library["libs/files<br/>inspection and storage"]
  library -->|checks replies against the approved list| scanner[Scanner]
  library -->|stores clean bytes| storage[File storage]
  computer[Assistant computer] -->|sends saved files| files
```

Browse [all server entry points and request handlers](../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Did the file pass every check?"} -->|Yes| yesPath["Save and share it"]
  decision -->|No| noPath["Refuse with a reason"]
```

- Malware, failed scans, macros and links that load outside content stop an upload.
- An overdue virus list adds a warning to a clean member attachment. Screenshots and
  assistant files need a current list.
- Later joiners cannot open older attachments.

<details>
<summary>Technical details</summary>

This folder handles files people attach to conversations. The server checks access
and uses [Files](../../../../libs/files/README.md) to inspect, scan and store uploads.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/files/publication/assistant-files.test.ts
```
