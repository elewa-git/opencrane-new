# First owner and invitation journey

## Result

**PASS.** One fresh slot-1 package completed the owner claim, first invitation,
member join and ordinary-member refusal. The package used the free stand-in model.
The application image came from source commit `a23892bf7cc716bdc7106946bcd74774864c0fcc`.

## Steps

1. At 1280 px, the signed-in person claimed the fresh package: **PASS**.
2. At 390 px, the claim page and People page loaded: **PASS**. Access was ready at
   once; People showed “Invite people”. The pending message did not appear.
3. The pending path and “Check access” action are covered by
   `keeps People pending for the first owner after $limit` in
   `apps/web/src/app/people/members-screen.spec.ts`. Its eleven-reply and ten-second
   cases both check the pending message, click “Check access” and confirm ready access.
4. At 1280 px, the owner opened People and created the first invitation: **PASS**.
5. The invited person signed in and joined: **PASS**. After the join, the owner’s
   People page showed the invited member.
6. The ordinary member could not see “Invite people”. Their invitation request
   returned HTTP 403 with `access_refused` and a recorded refusal: **PASS**.

## Harness retries

All retries used the same fresh package. No product code changed during the run.

- The first launch had the wrong private receipt folder, so it could not find the
  owner token. I corrected the folder and continued on the same package.
- The TLS files were one folder below where the runner expected them. I copied them
  to the expected private folder and continued on the same package.
- The runner called `setViewportSize` on a browser context. Playwright provides that
  method on a page. I corrected the call and resumed after the successful claim.
- The join runner waited for an “Invitation accepted” heading. The page had already
  moved to the welcome route. I changed the runner to wait for the welcome or
  workspace route. The same package’s People page then confirmed the member had joined.
- Two continuation attempts used the old “People” heading. The current heading is
  “People & groups”. I updated the selector and continued on the same package.
- A direct sign-in return path did not complete in the runner. I used its existing
  sign-in link flow to sign in the member and continued on the same package.
- The refusal response includes `recorded: true`. The old check rejected that field.
  I updated the runner to check HTTP 403, `access_refused` and the recorded receipt.

## Environment and evidence

- Date: 6 December 2026.
- Install: fresh packaged install in slot 1; package namespace `opencrane-package-1`.
- Sign-in: test accounts in the OpenCrane 2 Dev organisation.
- Model: free stand-in.
- The documented `accepted-dev-box-366` host-risk setting was used for package-up
  because this development box has swap and crash reporting enabled.
- The temporary test sign-in redirect was restored after the run. Slot 1 was released.
- Screenshots and 21 package service logs remain in the private task receipt because
  they contain test-account details. The result summary is in `result.json`.

## Guard tests and source checks

The later changes affect tests only. The fresh-package result above still applies.

- Guard removal proof: **PASS**, 19 of 19. Each run removed one guard in memory,
  ran the named test and ended that process. The product files were never edited.
  [guard-results.json](guard-results.json) records each removal, failing test and
  observed failure. It also records the unchanged product file hashes.
- Focused tests: **PASS** twice, 289 tests in five files on each run. The final
  runs took 162.51 seconds and 156.01 seconds. Both used at most two workers and
  the shared PostgreSQL test database.
- Typecheck: **PASS**, including packages and dev-stack commands.
- Changed-file ESLint: **PASS**, with no warnings.
- Event catalogue: **PASS**, all 179 event types agree.
- Knip: **PASS**. Its two existing configuration hints remain.
- Changelog check: **PASS**.
- Markdownlint: **PASS**.
- Fresh journey in this round: **NOT RUN**, because product behaviour is unchanged.
  Live pending and “Check access” also remain **NOT RUN**, as described above.

The tests now distinguish a later ownership change from initial setup and count
both ways to read the admission receipt. They check the invitation method and
body separately, bypass unavailable claim history for an established actor, and
release pending access only after the cutoff or route timeout. Controlled polls
and handler completion signals replace the timing sleeps. Shared fixtures live
in the server test support folder. No dependency was added.

Raw test and gate logs remain in the private task receipt. They include
`people-seed-type.log`, `people-receipt-reuse-final.log` and the two final focused
run logs. No raw logs were added to the repository.
