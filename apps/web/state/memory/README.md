# Memory requests and saved facts

A person can search the facts they are allowed to read, check where a fact
came from and save a fact. These helpers run in the browser while the
[Memory panel](../../src/app/features/memory/README.md) is open.

## What it is responsible for

Keep the selected scope and each search separate. Discard late replies after
a change of scope. When Server is still applying permissions, wait briefly
for the read to become available. Stop waiting as soon as access is refused.

Check the text and audience before a save. If a reply is lost, the panel can
check the original command without creating another fact.

## Main files

[Requests](requests/README.md) checks incoming replies. [Forget](forget/README.md)
keeps each removal separate while the panel stays open. [Save](save/README.md)
tracks a new fact. [Edit](edit/README.md) corrects a specific revision.

| File | What it does |
| --- | --- |
| [Panel store](memory-panel.store.ts) | Own the current scope, search, page, detail and removal reviews. Wait for access before loading anything. |
| [Reads](requests/memory-panel-reads.ts) | Read scopes, lists and details and limit the time spent waiting for permissions. |
| [Removed facts](memory-panel-forget.ts) | Drop hidden text and keep other reviews intact. |
| [Read results](requests/memory-panel-reads.types.ts) | Tell a failed read from a confirmed removal. Only a checked result carries a response body. |
| [Readable scopes](memory-panel-data.ts) | Keep collections without read access out of the selector. |
| [Save input](memory-panel-store-input.ts) | Use [the command validator](../../../../libs/protocol/memory/save/src/save.ts) for the draft and explain any text or audience errors. |
| [Save](save/memory-save.store.ts) | Keep one draft and its source. Check the command id after a lost reply and confirm only a receipt for this scope. |

[The Forget store](forget/memory-forget.store.ts) tracks the exact revision being
reviewed. A receipt for an earlier revision leaves the request unconfirmed.
[The request helper](requests/memory-change.ts) checks replies with the validator
from [Protocol](../../../../libs/protocol/memory/receipts/README.md) for
that operation. It sends the command only on the first request and
uses its id for later status checks.

[The editor store](edit/memory-edit.store.ts) keeps the draft and revision together
until Server confirms a correction. After acceptance it waits for the new
revision to appear. A failed refresh can repeat the read without repeating
the correction.

[Dialog focus](../dialogs/README.md) keeps each return target separate. A change of
scope cancels pending keyboard actions as well as the previous requests.

## How it connects

The [Server Memory routes](../../../server/src/memory/README.md) decide which
facts a member may read or change. The reader uses [Protocol](../../../../libs/protocol/memory/reads/README.md)
to check each reply, then compares the scope and fact ids with the request.
The [reply values](../../../../libs/protocol/memory/reads/src/read-values.ts)
tell Web which sources can carry a label or link.
The panel store holds one visit in memory. When the requester changes or
loses access, it cancels pending reads and clears the draft and search.
No fact text goes into browser storage.

## How to run or test it

Run the panel tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/**/*.spec.ts' --include='../state/memory/**/*.spec.ts'
```
