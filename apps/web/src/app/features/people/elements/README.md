# People lists and forms

These controls serve the [directory](../directory/README.md) and
[group details](../groups/README.md). They share the way People displays
memberships, permissions and invitation results.

## What it is responsible for

Show members and groups, find people to add and create an invitation link.
A newer search replaces earlier results. An access refusal from any outstanding
search still clears protected details.

## Main files

- [members-list.component.ts](member-list/README.md) shows search results from the
  [member list store](../../../../../state/people/members/search/members.store.ts) and reports permission to invite.
- [groups-list.component.ts](group-list/README.md) shows the groups and their shared assistants.
- [group-detail.component.ts](membership/README.md) lists members and opens a removal review through its parent.
- [group-add-panel.component.ts](add-member/README.md) passes search text to a
  [search store](../../../../../state/people/groups/group-search.store.ts) for this panel.
  The store waits for typing to pause and ignores earlier results.
- [invite-panel.component.ts](invite/README.md) handles focus and copying. Its
  [invitation store](../../../../../state/people/invitations/invite.store.ts) checks the
  address and requests a link with an expiry.
- [People styles](people.css) keep buttons and notices consistent across screens.
  The [member list](member-list/members-list.component.css),
  [group list](group-list/groups-list.component.css) and
  [group membership](membership/group-detail.component.css) each arrange their own
  rows and actions for wide and narrow screens.

## How it connects

The [member search](../../../../../state/people/members/search/member-search-api.ts) serves both member lists.
The group screen sends any requested membership change. The invitation drawer
checks the original command if the save reply is lost. The operator sends the link.
The recipient [accepts it after signing in](../invitations/README.md), which
creates the personal assistant. A full invitation list is unavailable.

## How to run or test it

Run the panel tests and their parent screens together from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/people/**/*.spec.ts'
```
