# Viewing a registered integration

Show the latest connection details, catalogue changes and publication result for one server.

## What it is responsible for

Keep the member on the same page while refreshing. When access ends, hide private details
and focus the explanation.

## Main files

The [detail component](integration-detail.component.ts) shows the [current
facts](integration-detail.component.html). [Focus helpers](integration-detail-view.ts)
return the keyboard to a lasting control after a retry.

The screen formats check times, review counts and status announcements from read-only values.
The store keeps the saved policy and decides whether a review can be submitted.

## How it connects

The [register](../integration-register.component.ts) opens the chosen server. The [details
store](../../../../../../state/tools/details/README.md) reads its policy and follows saved
publication changes.

## How to run or test it

Run the [detail tests](integration-detail.component.spec.ts) and the [review
scenarios](../review/checks/review-changes.spec.ts) for a stale policy or expired access.
