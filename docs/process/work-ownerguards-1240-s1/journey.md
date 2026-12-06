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
