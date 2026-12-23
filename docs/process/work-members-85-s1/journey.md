# Invite and manage a colleague

Journey on a fresh dev stack: PASS

The package was installed fresh in slot 1 on 5 December 2026, from
`11ad20c746b0dff40d8fecfa75b17bf5dbd89893`. Browser checks used the installed
Playwright at 1280 and 390 pixels. Both widths completed the required steps.
The desktop automation resumed after test-probe corrections described below;
the product images did not change during this install.

## Install and cleanup

- PASS: [CI](https://github.com/elewa-git/opencrane-new/actions/runs/47525082172),
  [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47525086013)
  and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47525089172).
  Both approval artefacts were present and unexpired before preparation.
- PASS: slot 1 was free, about 120 GB was available and k3d DiskPressure was False.
  Load stayed below 6 for the required five-minute window before claiming.
  The live pilot was left alone. A stale slot-1 forwarder from the earlier attempt
  was stopped before the normal claim succeeded.
- PASS: fresh package startup, warm-up, coordinated backup and package health check.
  The ordinary Compose status command reported unavailable services on this package
  path; the package-specific check passed.
- The install used `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` for the
  documented dev-box swap and crash-reporting exception. It kept the fleet marker.
  It used the stand-in model. Real-provider spending was 0 euro cents.
- Screenshots, results, startup logs and service logs were saved before teardown.
  The owned forwarder was stopped. `down.sh --id 1` ran; its wrapper returned 143.
  Follow-up checks confirmed slot 1 free, its package namespace absent and its
  loopback forwarder port closed. No stack is retained by this task.

## Browser steps

Each row passed at both widths. Refusals used the visible page and direct requests
where the page correctly hid an action.

1. An admin opened People, created an invitation and copied the actual link.
   The form explained that joining creates a personal assistant.
2. Another signed-in account was clearly refused. The matching account joined,
   received its assistant and completed a chat through the browser.
3. The admin changed Member to Admin and back. The promoted person could open
   People. After demotion, ordinary-member edits were refused again.
4. An ordinary member's role edit returned 403. An owner edit returned 409.
   The corresponding forbidden controls were absent from the page.
5. The admin could not read the colleague's private history or open its viewer.
6. A live computer viewer and chat sockets were open before confirmed removal.
   The review said “This cannot be undone.” and allowed confirmation.
7. Fresh requests, existing sockets, the viewer and gateway credentials were
   blocked within 60 seconds of the saved removal event. The admin still received
   403 for private history, and its two saved messages remained in the event store.
8. A matching account opened an expired invitation and saw the clear expiry refusal.
   Its acceptance request returned 409 with `expired_invitation`.

Expired invitations were prepared as old invitation events, through the event
store. The gateway probe prepared a separate active test turn with the existing
event contracts. An actual gateway call returned 200 before removal. Existing
credentials and newly issued credentials both received 403 after removal.
Tokens had more than 60 seconds left when removal was saved, so expiry did not
explain the refusals. This measured use at the gateway, rather than signature
validation alone. The browser's own chat was used for the private-history check.

## Removal measurements

Times below are milliseconds after the saved `member.removed` event.

| Observation | 1280 px | 390 px |
| --- | ---: | ---: |
| Fresh request refused | 271 | 271 |
| Viewer cleared | 278 | 353 |
| All previously open sockets blocked | 1184 | 1361 |
| Existing gateway credentials refused | 670 | 820 |
| Fresh gateway credentials refused | 864 | 1319 |
| Private-history request | 403 | 403 |
| Saved private messages before / after | 2 / 2 | 2 / 2 |

Saved removal times were `2026-12-05T14:31:50.226Z` and
`2026-12-05T14:33:24.457Z`. The [safe step results](results.json) contain the
observations, including desktop checks repeated during probe corrections.
These are observed times; this slice promises the 60-second bound.

## Screenshots

Form values and account addresses are masked. Each screenshot also passed a
check that the page fitted its viewport width.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Invitation form | [View](invitation-form-1280.png) | [View](invitation-form-390.png) |
| Copied link | [View](invitation-link-1280.png) | [View](invitation-link-390.png) |
| Wrong account | [View](wrong-account-1280.png) | [View](wrong-account-390.png) |
| Assistant chat | [View](colleague-chat-1280.png) | [View](colleague-chat-390.png) |
| Ordinary member refused | [View](ordinary-member-refused-1280.png) | [View](ordinary-member-refused-390.png) |
| Owner protected | [View](owner-protected-1280.png) | [View](owner-protected-390.png) |
| Admin role review | [View](role-admin-review-1280.png) | [View](role-admin-review-390.png) |
| Admin role confirmed | [View](role-admin-confirmed-1280.png) | [View](role-admin-confirmed-390.png) |
| Promoted admin in People | [View](promoted-admin-people-1280.png) | [View](promoted-admin-people-390.png) |
| Member role review | [View](role-member-review-1280.png) | [View](role-member-review-390.png) |
| Member role confirmed | [View](role-member-confirmed-1280.png) | [View](role-member-confirmed-390.png) |
| Live viewer | [View](viewer-before-removal-1280.png) | [View](viewer-before-removal-390.png) |
| Removal review | [View](removal-review-1280.png) | [View](removal-review-390.png) |
| Removal confirmed | [View](removed-1280.png) | [View](removed-390.png) |
| Removed chat | [View](removed-chat-1280.png) | [View](removed-chat-390.png) |
| Removed viewer | [View](removed-viewer-1280.png) | [View](removed-viewer-390.png) |
| Expired invitation | [View](expired-invitation-1280.png) | [View](expired-invitation-390.png) |

## Earlier attempts and corrections

- FAIL: the first fresh package on `7e8c6088d` passed invitation checks, then the
  driver navigated away before the join page finished its membership check.
  Waiting for the page's own navigation fixed the driver.
- FAIL: the next fresh package passed desktop invitation, chat, roles and refusals,
  then its removal review stayed incomplete. Stand-in mode had no routines read
  table or checkpoint. The [earlier review](before-fix-removal-1280.png) shows this.
  The product fix starts the existing worker in every model mode and includes it
  in backup and restore checks. Routine execution stays disabled.
- FAIL: the first probe on the corrected fresh install checked token signatures
  and computer readiness alone. Those checks intentionally omit current member
  access. The [probe failure](probe-failure-1280.png) was not a gateway result.
- FAIL: follow-up probe setup missed the router's model fallback, then confused
  its own empty conversation with the browser chat and tried to save the fallback
  into a legacy event. The [fixture failure](fixture-failure-1280.png) is retained.
  The corrected probe validates its events, prepares work before the review,
  requires an accepted gateway call and checks the actual browser chat history.
  Desktop removal was then completed with an unused colleague account; mobile
  ran from invitation through expiry. No removed account rejoined.

Logs and screenshots were preserved before each earlier teardown. Raw logs and
large captures stay outside the repository. Their filenames include
`package-up.log`, `service-server.log`, `service-worker-routines.log`,
`gateway-probe.log` and `browser-continuation.log`.

## Source checks and cleanup

PASS: changed web tests, then all 1730 web tests in 99 files with two workers,
file isolation and original timeouts; web build; 135 package tests followed by
77 changed tests again; 283 chart-render tests twice and 42 chart-contract tests
twice. CI also passed its normal web and root checks for this commit.

PASS: full workspace, package and dev-stack typecheck, event catalogue, knip,
changelog, changed-file ESLint, Markdown, README checks, public privacy and secret
scan. The two expected UI test failures and package test failures were observed
before their implementation commits. Intermediate CI caught the README length
and the separate chart assertion; both were corrected.

Earlier local aggregate runs exposed a long Markdown-rendering test timeout under
load and shared browser storage between web test files and a gateway test exceeding its existing two-second
assertion. The isolated checks passed without changing timeouts or product code.

The change deletes the assistant selector, its state and its handler. It reuses
the existing invitation, role, removal and projection code. One shared helper
keeps older stand-in backups readable. It adds no dependency, event type or API
field. Shipped code is 69 added plus deleted lines. Independent review is left to
the orchestrator.

Two-second cutoff guarantees, shared-work reassignment, no-assistant choices and
rejoin cases are outside this slice.
