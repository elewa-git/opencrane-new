# Directory member list

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [People lists and forms](../README.md) › Directory member list

**Managing people and access**

Open the directory → **Search for a member by name** → Open their details

Before changing someone's role or access, an administrator has to find them. This list
searches members by name, shows the results in pages and links to each person's details.

## What it is responsible for

Show pages for the current search. Tell the directory when invitation permission changes
or a refusal affects an earlier page.

## Main files

The [list](members-list.component.ts) forwards search and paging actions. The
[template](members-list.component.html) shows counts, results and retry options.

## How it connects

The directory uses this list for its member results and handles lost access across its tabs.

The [member search store](../../../../../../state/people/members/search/README.md) reads
the directory. The [parent](../../directory/README.md) handles lost access across tabs.

### Business logic

- The directory is told when permission to invite changes.
- A refusal that affects an earlier page is also reported.
- Retry options are available within the list.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). [Member list
tests](../../directory/members-screen.spec.ts) exercise the list inside the directory.
