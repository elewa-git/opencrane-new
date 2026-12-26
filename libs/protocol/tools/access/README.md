# Tool access

## What this is

Check the list of people, teams and assistants who may use an integration.
An admin needs a current list before publishing a tool server for the first
time. Later, the editor can show grants that are still taking effect.

## Where it fits

The [Web editor](../../../../apps/web/state/tools/access/tool-audience.store.ts)
and [publication review](../../../../apps/web/state/tools/publication/initial-review-confirmation.store.ts)
check the replies they receive from Server. This [Tools](../README.md) package
checks those replies in the browser. It makes no requests and changes no grants.

```mermaid
flowchart LR
  editor["Web<br/>grant editor"] -->|requests a list or change| server["Server<br/>permissions"]
  review["Web<br/>first publication"] -->|reads the list| server
  editor -.-> access["Protocol<br/>tool access"]
  review -.-> access
  access -.-> progress["Receipts<br/>permission progress"]
  facts["Integration facts<br/>saved grants"] -.-> access
  access -.-> models["Model access<br/>recipient and command fields"]
```

## What it is responsible for

- Check current permission results before the first publication.
- Let an editor show up to 100 grants, including pending changes.
- Check the command reference and receipt after an uncertain save.
- Check the tool name used to ask why someone has access.

## Processes it handles

If a save loses its reply, Web keeps only the command ID and action.
It can check the original change before offering another. A reply from
the editor does not confirm the list for first publication. The review
also checks that the list is complete and belongs to this server.

## How to run or test it

Run these checks at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-access
nice -n 10 npx vitest run libs/protocol/tools/access/test
```

Read the saved reference before requesting the result of a grant.

```ts
import { toolAudienceReferenceSchema } from '@opencrane/protocol-tools-access';

const reference = toolAudienceReferenceSchema.parse({
  commandId: 'grant-42',
  action: 'grant',
});
```

## Where to read more

- [Field checks](src/README.md) and [examples](test/README.md) cover the two lists.
- [Message details](README.robot.md) list the exact limits.
- [Receipts](../../record/receipts/README.md) define when updates have finished.
- [Model access](../../models/access/README.md) supplies the grant fields.
- [Protocol](../../README.md) explains the other browser contracts.
