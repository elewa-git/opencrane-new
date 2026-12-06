# Terminal output masking

Journey on a fresh dev stack: NOT RUN

Two fresh startups reached the core browser check. The second retained the original
failure: the joined member's computer never became Ready. Kubernetes refused all
three computer pods. The admission policy requires a `16Mi` limit for every
memory-backed volume, but the checked template's `web` volume has an `8Mi` limit.
The policy and this template limit are unchanged from `origin/main`.

The refusing guard was `opencrane-dev-1-computer-pod`. No guard, deadline or
admission rule was changed. The focused member journey, both viewport checks and
saved screenshots remain NOT RUN. This capability still needs live qualification.

## Fresh-stack steps

1. PASS: waited for slot 1 to be free and load to stay below six for five minutes.
   The combined resource waits took 111 minutes and 44 seconds. Slot 2 is the live
   pilot and was excluded throughout.
2. PASS: claimed slot 1 and ran `infra/dev-stack/up.sh --fresh --id 1` on each attempt.
   Ownership setup, managed free-provider setup and website readiness passed.
3. FAIL: the core browser check timed out waiting for the joined member's computer
   to become Ready. The second attempt retained six pod-admission refusal events
   for three computer claims. No computer pod was created.
4. NOT RUN: send the terminal request as a member, watch its output at 1280 and
   390 px, save and reopen screenshots, and check signed-out viewer refusal.
5. PASS: copied startup and service logs before both teardowns. The second attempt
   also retained the original core error, pod list and Kubernetes events. There
   were no computer-pod logs to collect on that attempt because admission refused
   the pods.
6. PASS: `infra/dev-stack/down.sh --id 1` exited zero after both attempts. Slot 1
   reported free afterwards. No real model was used; spent 0 cents.

The first attempt's browser cleanup error hid its original failure. Its retained
event summary also has three computer claims, but its original cause is unconfirmed.
Its runner did not collect pod logs. The new computer image was absent from the
Kubernetes node's image list after that attempt; a direct pull succeeded. This
did not resolve the second attempt's admission refusal.

Raw files stay outside the repository. The two attempt folders retain
`startup.log`, `failure.log`, `last-error.log`, `server.log`, `computers.log`,
`qualification-failure.log` and `teardown.log`. The second also retains
`journey-error.log`, `pods.json` and `events.json`. The image pull record is
`computer-pull.log`. Temporary error-capture code was removed after diagnosis.

## Source checks

PASS: 53 focused tests twice against the installed image, typecheck, event catalogue
(179 types), Knip, changed-file ESLint, Markdown and changelog checks. The package
licence check accepts all 400 computer components and 104 installed notices. The
installed source matches the checkout. Removing the executor's process identity
check fails its targeted test; the check was restored afterwards.
[Small check record](checks.json).

The native fixture verifies live and final output, logs, reports, an unfinished final
line and a desktop PNG. It covers inherited and literal session values, provider
keys, bearer tokens, JWTs, private keys, binary data and oversized lines.
[Installed-image fixture screenshot](native-fixture.png) is fixture evidence; it is
not a fresh-stack journey screenshot.

An earlier full image-build wrapper failed its MCP wire checks R2 and R7. The same
checks fail with untouched `origin/main` source. The final direct image build,
installed-source check and terminal tests pass. Raw records: `initial-image-build.log`,
`codex-wire-initial.json`, `codex-wire-baseline.json` and `source-build.log`.
