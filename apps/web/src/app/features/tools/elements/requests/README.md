# Requests for new tools

Let a member request a tool or an administrator review outstanding requests.

## What it is responsible for

Show the queue that belongs to this session. Leave the draft and the result of a decision
with the request store.

## Main files

The [panel](addon-requests.component.ts) connects the [form and
list](addon-requests.component.html) to the selected view.

## How it connects

[My tools](../../personal/README.md) and [Integrations](../../integrations/README.md) share
this panel. The [request store](../../../../../../state/tools/register/requests/addon-requests.store.ts)
checks each reply.

## How to run or test it

Run the [panel tests](addon-requests.component.spec.ts) for both views, including a refused
request.
