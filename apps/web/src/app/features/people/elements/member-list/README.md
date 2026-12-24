# Directory member list

Find a member by name and open their details from the directory.

## What it is responsible for

Show pages for the current search. Tell the directory when invitation permission changes
or a refusal affects an earlier page.

## Main files

The [list](members-list.component.ts) forwards search and paging actions. The
[template](members-list.component.html) shows counts, results and retry options.

## How it connects

The [member search store](../../../../../../state/people/members/search/README.md) reads
the directory. The [parent](../../directory/README.md) handles lost access across tabs.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). [Member list
tests](../../directory/members-screen.spec.ts) exercise the list inside the directory.
