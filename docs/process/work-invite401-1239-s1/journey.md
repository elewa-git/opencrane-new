# Invitation sign-in on fresh installs

Journey on a fresh packaged install: **PASS**.

Date: 11 December 2026. Source commit: `b8e4d971b76e5508f3b132d228a3486065c635b6`.
The approved server image digest was
`sha256:3c780d0aecc9e72c5918f57aebdcbab1a5af892b28002116afbf4923cce743e1`.
Both image approval runs and the source CI run passed. The approval artifacts were
present and unexpired before preparation.

## First fresh install

| Check | Width | Result |
| --- | ---: | --- |
| Invitation page shows the expired-session message after a real HTTP 401 | 1280 px | PASS |
| Sign-in link returns to the same invitation after sign-in | 1280 px | PASS |
| Invitation page shows the expired-session message after a real HTTP 401 | 390 px | PASS |
| Sign-in link returns to the same invitation after sign-in | 390 px | PASS |
| Package check | Slot 1 | PASS |

The browser signed in, opened the invitation page and waited for its form. It then
cleared the session cookie and submitted the form. The packaged server returned HTTP
401 with `no_session`. The page showed “Your session has expired. Sign in again to
continue.” Its sign-in link kept the same invitation address in `returnTo`. Signing in
again returned to that invitation and showed the form at both widths.

- [401 message and return link at 1280 px](screenshots/invitation-401-1280.png)
- [401 message and return link at 390 px](screenshots/invitation-401-390.png)

The route used test-only invitation identifiers. The unauthorised request is refused
before the server checks invitation details, so this run did not accept an invitation.

The first package was removed with `package-down`, then the whole slot was removed
with `down.sh --id 1`. Slot 1 was free before the second install.

## Second fresh install

| Check | Width | Result |
| --- | ---: | --- |
| Sign-in establishes an authenticated session | 390 px | PASS |
| Signed-in browser reaches welcome setup | 390 px | PASS |
| Package check | Slot 1 | PASS |
| Full teardown after the check | Slot 1 | PASS |

The browser signed in to the second fresh install. `/auth/me` confirmed the session,
and the browser reached the welcome setup screen.

- [Second install sign-in at 390 px](screenshots/second-install-sign-in-390.png)

## Setup and teardown

Both installs used the approved stub model and spent **0 cents**. Package preparation,
installation and package checks passed on slot 1 for both installs. The documented
`accepted-dev-box-366` host-risk switch was used for each `package-up`; the host's
swap and crash-report findings remained unchanged.

Each install was removed with `package-down`, followed by `down.sh --id 1`. Both
teardowns completed. Slot 1 is free, and the slot 2 live pilot was left alone.
