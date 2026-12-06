# Invitation sign-in on fresh installs

Journey on a fresh dev stack: NOT RUN. Package preparation refused before an
install started. Slot 1 was released after removing the partial package namespace.
No browser behaviour was observed.

Date: 6 December 2026. The package source was `a23892bf7cc716bdc7106946bcd74774864c0fcc`,
the last product commit before this receipt-only change. The application and scanner
approval runs for that commit were on `main`. Package preparation checks for an
approval run on the current branch and exact commit. It found no such run for
`work/invite401-1239-s1` and refused. The saved failure log contained only the generic
message `Package command failed`.

## Requested checks

| Check | Width | Result |
| --- | ---: | --- |
| Invitation 401 message and return link | 1280 px | NOT RUN |
| Invitation 401 message and return link | 390 px | NOT RUN |
| Sign in on the second fresh install | 390 px | NOT RUN |
| Full teardown between fresh installs | Slot 1 | NOT RUN |

The expected result is an expired-session message and a link whose `returnTo` value
points to the same invitation. The signed-in member would then return to that
invitation. Package preparation did not complete, so none of these results were
observed. No screenshots were created.

## Package attempt

Slot 1 stayed free and the one-minute host load stayed below 6 for five minutes.
I claimed slot 1 and tried package preparation from the approved product commit.
The approval runs available for that commit belonged to `main`, while the current
branch was `work/invite401-1239-s1`; the package checker requires both the branch and
commit to match. Preparation created a namespace before it stopped. I removed that
namespace, ran `down.sh`, and confirmed that slot 1 was free. The raw failure log is
kept outside this receipt; it contains no detail beyond the generic refusal.

The Playwright capture uses `approvePersona()` from `browser-persona.ts` for the
welcome survey. It was not run because no install was ready.

## Result summary

- Journey: NOT RUN.
- Package preparation: FAIL, because no approval run matched the checked-out branch
  and product commit.
- Product behaviour: NOT RUN; no product bug was observed.
- Model spend: 0 cents.
