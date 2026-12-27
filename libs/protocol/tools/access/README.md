# Tool access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Tool access

**Publishing a tool server**

Choose who has access → **Check the access list** → Review first publication

## What this is

Before a tool server is first published, an admin needs to know exactly which people, teams
and assistants may use it. This package checks that list when it reaches the browser. Later,
it also lets the editor show grants that are still taking effect.

## Where it fits

The Web grant editor and the first publication review use these checks on replies from
Server, while the package itself makes no requests and changes no grants.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is this server's list current and complete?"} -->|Yes| yesPath["Publication review can continue"]
  decision -->|No| noPath["Cannot confirm the list"]
```

- First publication needs current permission results in a complete list that belongs to the
  same server.
- The editor can show up to 100 grants, including pending changes, but its reply does not
  confirm the list for first publication.
- If a save loses its reply, Web keeps only the command ID and action so it can check the
  original change before offering another.
- The tool name is checked when someone asks why a person has access.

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
