# Tool access and personal choices

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool catalogue](../../README.md) › [Source](../README.md) › Tool access and personal choices

**Choosing how an assistant uses tools**

Receive access to a tool → **Choose Allow, Ask or Block** → See why a tool is unavailable

Some members want an assistant to ask before it uses a particular tool, while others prefer
to block it. This part saves that choice and explains why a tool cannot be used.

## What it is responsible for

Check saved grants and the current tool policy. A failed permission check must
remain distinguishable from a confirmed missing grant.

## Main files

- [tool-permissions.ts](tool-permissions.ts) records Allow, Ask or Block for the
  [member signed in to Server](../../../../../apps/server/src/integrations/access/tool-permissions.ts).
  The [choice](../../../../protocol/tools/permissions/src/tool-permissions.types.ts) cannot
  name another member or server.
- [tool-explanation.ts](tool-explanation.ts) checks the viewer and the
  [requested person, assistant and tool](tool-explanation.types.ts).
- [member-availability.ts](member-availability.ts) adds bounded tool explanations to a checked inventory.
- [access-explanation.ts](access-explanation.ts) checks grants and explains policy decisions.
- [Grant changes](access-changes.ts) check the tool and recipient before saving one change.
- [The grant reader](access-reads.ts) checks the original events before reporting their status
  to the [access route](../../../../admin/permissions/src/integrations/access-reads.ts) and
  [integration facts](../facts.ts).

## How it connects

Server checks the session, then shows the saved choice or explanation in the member's tool
list.

The [Server route](../../../../../apps/server/src/integrations/access/explanation-routes.ts)
checks the session and query. Only that route can ask Catalogue to check the
viewer and load an explanation. [People](../../../../people/README.md) supplies
the inventory. The [member routes](../../../../../apps/server/src/members/directory/inventory-routes.ts)
can include a limited list of explanations for each tool server.
[Member review values](../../../../protocol/people/inventory/src/review-values.ts)
give Catalogue and Web the same list limit and permission results.

[Chat](../../../../../apps/server/src/chat/README.md) supplies the member’s access
and account settings. A notice can recognise an account due for renewal without
refreshing it. Offering a tool for use requires a current account.

### Business logic

- Members can change only their own choice.
- A failed permission check is reported separately from a confirmed missing grant.
- An account due for renewal can appear in a notice, but offering its tool requires a
  current account.

<details>
<summary>Technical details</summary>

Members can choose when their assistant may use a tool and see why a tool is unavailable.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/people/inventory/member-inventory.test.ts`
from the repository root with the disposable NATS, PostgreSQL and OpenFGA fixtures.
