# Website state

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Web](../README.md) › Website state

**Using OpenCrane in the browser**

Take an action on screen → **Track the draft or request** → Show the confirmed result

When someone types a message, edits a survey answer or changes a colleague's access, the
website has to remember what they did and what came back. It keeps unfinished work apart
from answers the server has confirmed, so a draft is not mistaken for a saved change.

## What it is responsible for

- Keep screen state private to Web. Other applications share the contracts in
  [Protocol](../../../libs/protocol/README.md).
- Keep tests for a store beside it so a change to a draft can be checked without
  opening the entire website.

## Main files

[Grant choices](access/README.md) name the resources, recipients and actions
shown by the directory and access editors.

[Dialog focus](dialogs/README.md) remembers which button should receive focus when
a nested dialog closes. Each dialog has its own store.

Use [the same browser checks](viewport.ts) for phone widths and page visibility.
Menus, participant selection and file drops follow the same breakpoint.
A hidden workspace cannot mark messages as read.

[Presentation](presentation.ts) gives screens shared status names and shows saved
actions in UTC so approvals, screenshots and closed conversations agree.
The directory and integration register use a 24-hour UTC clock for the last
successful read.
The short time on a file card, a recovery message or a live announcement
uses the reader's local clock.
Claim, provider status and grant messages use a label from the page’s own
list or a fixed fallback. They never display an unfamiliar server code.

When a change affects both saved content and access, the
[progress check](projections.ts) requires both [status fields](projections.types.ts)
to say `current`. The [tests](projections.spec.ts) cover a missing receipt
status and an unfamiliar answer from either read. The same check applies
to provider setup, model and tool access, group changes, membership,
ownership, shared assistants and opening a private assistant session.
Each store still checks its own request reference and decides when to refresh.

[Account](account/README.md) checks membership, monthly budgets and the member’s personal plan.

[Computers](computers/README.md) checks viewing permission while a person
watches the assistant's desktop.

[The live connection](connection/README.md) checks incoming messages and stops
private delivery on sign-out. Chat and the account card each own their connection.

[Conversations](conversations/README.md) keeps the recipients a sender reviewed.
It also checks the result of starting a private session with a shared assistant.

[Files](files/README.md) builds the conversation addresses used by message
cards and downloads. It cancels preview reads and clears local copies on close.

[Identity](identity/README.md) checks sign-in, ends private delivery on sign-out
and handles the first owner's claim.

[Memory](memory/README.md) checks the facts returned to the current member
and distinguishes a saved fact from a request that still needs checking.

[Models](models/README.md) checks model permissions, spending limits and evidence for a charge.

[Navigation](navigation/README.md) gives each address a new page and
checks welcome progress before opening the workspace.

[Onboarding](onboarding/README.md) reads the welcome survey, keeps drafts
and checks each save. The progress store owns confirmed answers. A separate
survey store holds edits until the person submits them. The review store
checks the current persona and keeps unsaved edits beside a newer version.
The welcome chat store checks that setup can start, then reads the saved
question and checks the result of a reply.

[Organisation](organisation/README.md) reads tasks and limits the phone and
desktop menus to the destinations permitted by the active page.

[People](people/README.md) keeps the directory, invitations and group creation
separate from the shorter searches inside a tab or panel. The member and
group pages each own their review and the outcome of any saved change.

[Record](record/README.md) keeps history filters, older results and the evidence
for a selected change. Closing the detail prevents late replies reopening it.

[Tools](tools/README.md) checks registration, compares the saved tool lists
and follows permission changes after a lost reply. The register separates
requests from members and the settings an administrator can change.

## How it connects

Each screen passes a person's actions to its own store and displays the values that come
back.

A screen passes a person's actions to its store and reads back the resulting
values. Closing the page discards temporary state. Only Server can confirm a
saved answer. For example, a late reply may suggest an account name after
the person has already typed a different one. The survey keeps the typed
name. The [Web guide](../README.md) explains where the data comes from.

### Business logic

```mermaid
flowchart TD
  decision{"Are content and access both current?"} -->|Yes| yesPath["The change is shown as complete"]
  decision -->|No| noPath["Its progress still needs checking"]
```

- Only the server can confirm that something was saved.
- A change affecting both content and access counts as complete only when both are reported
  as current.
- Saved actions appear in UTC so shared records agree, while brief notices use the reader's
  local clock.
- Messages about claims, provider status and grants use familiar wording instead of showing
  an unknown server code.

## How to run or test it

From the repository root, run the Angular tests with
`nice -n 10 npm test -w apps/web -- --watch=false`.
Use `--list-tests` to check which files Angular found.
