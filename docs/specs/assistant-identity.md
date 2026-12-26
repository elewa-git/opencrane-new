# Assistant identity: birth, growth and several assistants

Draft with owner decisions of 24 December 2026. Nothing here is built or approved for
building. It follows [step 9 of the migration plan](../architecture/migration-plan.md),
which creates `libs/agents/identity` without changing behaviour.

## What we want

Every assistant has its own identity: how it introduces itself, its style, its
priorities and what it helps with. A person shapes that identity through a guided
process and can return to it at any time. The same process serves a member's own
assistants and the assistants a group shares.

## Decided

Owner decisions, 24 December 2026.

### One computer for a member's own assistants

A member's own assistants share one computer. This changes owner decision 6
of 1 October 2026, one computer per assistant, for personal assistants only. Each shared assistant keeps its own computer.

- It avoids paying for a computer for each extra personal assistant.
- The member's assistants share files, browser sign-ins and disk. Different personas
  are not separate security boundaries. Say so when a member adds an assistant.
- A member's computer is never shared with another member or a shared assistant.
- Conversations stay separate threads. Each turn uses the persona of its own assistant.

[plan.md](../../plan.md) and the [glossary](../../GLOSSARY.md) still describe one
computer per assistant. Update both when this spec is approved.

### No limit on the number of assistants

A member can create as many personal assistants as they like. They share one computer
and the member's budget, so an extra assistant adds no computer and no extra money to
spend. Budget limits and approvals apply as they do today. The list of assistants must
stay easy to search and use when it is long.

### Every member gets an assistant during onboarding

- Remove the invitation choice to join without a personal assistant. Joining always
  creates the member's first one, and the survey shapes it.
- A member can still skip the survey. Their assistant then uses the default persona.
- New members always get the assistant version of the welcome. While the assistant is
  being prepared, say so and let them continue with the survey.
- We are not live yet, so nobody needs converting. Remove the choice of no assistant and
  its version of the welcome completely, and start test installations afresh. Revisit this
  if a customer goes live before it is built.

### Restructure first

Finish the [domain migration](../architecture/migration-plan.md) before building any part
of this spec. Decide after that whether a part of it helps the pilot.

## Words we use

| Word | Meaning |
| --- | --- |
| Identity | The numbered persona revisions of one assistant and the revision approved for use. |
| Shaping | The guided process that ends in a new revision: questions, a draft, a comparison, then approval. |
| Birth | The first shaping of an assistant. |
| Growth | Any later shaping, started by a person or by a suggestion from the assistant. |
| Assistant owner | The person who approves the identity of an assistant. |

Use "Shape your assistant" on screen. Birth and growth are design words. They share
one package, because both create revisions of the same identity.

## What we take from Grok

Based on xAI's public pages, read on 24 December 2026. We have not tried the product.

| Grok | Our version |
| --- | --- |
| A new bot starts with a name, a picture and a first chat about its job. | Start with a name, a picture and the job. Then ask the guided questions and show a draft to approve. |
| An account can hold many bots. | A member can have as many assistants as they like. |
| Each bot has its own memory and routines. A few facts about the person are shared by all their bots. | Each assistant has its own identity. Personal Memory stays with the member, so their own assistants can all use it. |
| A bot decides what to remember without asking. | Facts go to Memory under its existing rules. A change in behaviour needs approval. |
| An owner or manager approves what a team bot learns from teammates. | The assistant owner approves each change to a shared identity. |
| Conversations with a team bot stay private to each person. | Keep this. No private conversation or personal fact enters a shared identity. |
| A bot can be shared as a template. | A later option: copy the approved persona to a new assistant. Never copy Memory, keys or chats. |
| Bots message each other and hand over work. | Out of scope. Delegated work is parked. |

We keep two things Grok's pages do not describe: numbered revisions, and a clear
approval before a change takes effect.

## How it works

### Birth

1. The person picks a name, a picture and the job.
2. They answer the guided questions. For a personal assistant, these are today's four
   survey steps. For a shared assistant, they cover the group's work, its audience,
   the style and the tasks.
3. The system writes a draft from those answers alone.
4. The assistant owner edits and approves it. Until then the assistant uses the
   default persona.

### Growth

A person can restart the questions, or edit the current persona directly. They see the
new draft beside the approved one. The approved persona stays in use until they approve
the new one. They can also bring back an earlier revision, which creates a new revision
with the same text.

An assistant may suggest a change, for example after several similar corrections. It
gives the proposed wording and the reason. It can never approve its own suggestion. The
persona cannot grant tools, access, models or budget.

### Facts or behaviour

- "The board meets on the first Monday" is a fact. It goes to Memory.
- "Always start with a short summary" is behaviour. It becomes a suggested revision.

For a shared assistant, a suggestion may use only text the requester chose to share.
Show that text to them before it goes to the assistant owner.

## Rules for each kind of assistant

| | Personal | Shared |
| --- | --- | --- |
| Assistant owner | The member | A named member of the owning group, chosen by an administrator |
| Who sees the persona | The member only | Everyone who can use the assistant |
| Who can suggest a change | The member or the assistant | Anyone who can use it, or the assistant |
| Computer | One for all of the member's own assistants | One for each shared assistant |
| Payer | The member's own budget, shared across their assistants | The paying group, as today |
| When the assistant owner leaves | The assistant follows today's departure rules | The approved persona stays. An administrator names a new owner before any further change. |

## What has to change

- **Saved history.** Personas are saved in the member's stream with the member's key.
  Save new identities in a stream and with a key that belong to the assistant. Leave
  existing personas readable where they are; never rewrite saved events.
- **Joining.** The [invitation](../../libs/people/main/src/membership/invitations/invitations.ts),
  its form and the reaction that creates the assistant all allow no assistant today. So do
  the welcome, the Account page and persona review. Remove the choice from each, along with
  its event values and catalogue entries.
- **Assistant ID.** A member has one personal assistant because its ID is calculated from
  the organisation and the member. Keep that ID for the first assistant and give each
  extra one its own. Models, Computers and the welcome all rely on the current rule.
- **Computers.** Each computer is claimed for, and named after, a single assistant today.
  A member's assistants need to find the same one. Starting, suspending, replacing a lost
  computer and live viewing must work for all of them. Removing one assistant must not
  remove a computer another still uses. Tool access is still checked per assistant.
- **Turn start.** Shared assistants and shared-only turns receive no persona today. They
  would receive the shared identity, and never a member's personal one.
- **Catalogue.** New event types need entries in [the event catalogue](../architecture/events.md)
  and in `libs/events` in the same change.

## Order of delivery

Each part is a separate feature with its own ticket, and lets a person do one new thing.

1. **An assistant for every new member.** Remove the choice to join without one.
2. **Reshape a personal assistant.** Add a lasting link in Account, a comparison with the
   approved persona, and the option to bring back an earlier revision. Reopen
   [#101](https://github.com/elewa-git/opencrane-new/issues/101), which is parked, when this starts.
3. **Shared identities.** An administrator names an owner, who shapes and approves it.
4. **Several personal assistants.** They share the member's computer.
5. **Suggested changes.** The assistant proposes a revision and a person decides.

## How we will know it works

- Everyone who accepts an invitation gets an assistant.
  Skipping the survey leaves them with a working assistant and the default persona.
- A member reshapes their assistant. The old persona answers until they approve the new one.
- Two devices approve different drafts. Only the reviewed, current draft can win.
- Two members use one shared assistant. Both get the same persona, and neither sees the
  other's chats, facts or survey answers.
- A member with two assistants gets a different persona from each, with one budget and one
  computer. A file saved with one is there for the other. Removing one leaves the other working.
- A shared assistant cannot reach any member's own computer.
- A persona that asks for more access gains none.
- Someone who loses access to an assistant can no longer read or change its persona.

## Sources

[Using bots](https://docs.grok.com/grok-bot/bots) ·
[Team Bots](https://grok.com/news/team-bots) ·
[Introducing Grok Bot](https://grok.com/news/introducing-grok-bot) ·
[Designing Grok Bot](https://grok.com/news/designing-grok-bot)
