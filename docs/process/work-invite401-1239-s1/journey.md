# Invitation sign-in on fresh installs

Journey on a fresh dev stack: NOT RUN. Package preparation refused before an
install started. Slot 1 was released after removing the partial package namespace.
No browser behaviour was observed.

Date: 6 December 2026. The code under test was `main` at
`a23892bf7cc716bdc7106946bcd74774864c0fcc`, the last product commit before this
receipt-only change. Both successful approval runs for that commit were on `main`,
and their image and approval files were still available.

Run 1 used the receipt branch, so package preparation correctly refused its source.
For run 2, I used the clean checkout at the approved main commit. It was detached,
and package preparation could not start because that checkout had no installed
`minio` dependency. The requested local `main` branch already belongs to another
worktree, which is the live pilot. I left that worktree alone. Slot 1 was also still
shared with an active task, so I did not claim it. I did not bypass the package
approval check or install anything.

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

## Package attempts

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
- Package preparation: NOT RUN to completion. Run 1 had no approval for its branch.
  Run 2 could not start because dependencies were absent; using the required local
  branch name would have required moving the live pilot's branch.
- Product behaviour: NOT RUN; no product bug was observed.
- Model spend: 0 cents.
