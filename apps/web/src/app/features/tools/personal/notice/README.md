# Connection notice in chat

Show which personal accounts the current assistant needs.

## What it is responsible for

Open the relevant app in My tools without losing the current conversation or a draft.

## Main files

The [notice component](personal-connection-notice.component.ts) lists the missing
connections in the [notice template](personal-connection-notice.component.html).

## How it connects

The [notice store](../../../../../../state/tools/personal/personal-connection-notice.store.ts) checks
the current selection and clears private names when the member leaves. [My
tools](../my-tools.component.ts) opens the selected app.

## How to run or test it

Run the [notice tests](personal-connection-notice.component.spec.ts) with the [personal
tools suite](../README.md#how-to-run-or-test-it).
