# Invitation sign-in on fresh installs

Journey on a fresh dev stack: NOT RUN. The two-hour wait ended while the shared
slot reservation still needed an owner decision. The host also could not hold a
load below 6 for five minutes. No package was claimed or started.

Date: 6 December 2026. The product source prepared for the journey was
`a23892bf7cc716bdc7106946bcd74774864c0fcc`, with approved application and scanner
images available. No package image was installed, so there is no installed image
digest to report. The journey was planned for a fresh slot-1 package with the
stand-in model. Spend: 0 cents.

## Requested checks

| Check | Width | Result |
| --- | ---: | --- |
| Sign in on the second fresh install | 390 px | NOT RUN |
| Show the invitation 401 message and return link | 1280 px | NOT RUN |
| Show the invitation 401 message and return link | 390 px | NOT RUN |
| Tear down between the two fresh installs | Slot 1 | NOT RUN |

The expected result was an expired-session message and a link whose `returnTo`
value points to the same invitation. The signed-in member would then return to
that invitation. No browser result was observed because the packaged run did not
start.

## Wait and local checks

Slot 1 stayed free while the other task waited for an owner choice. Its review
asked whether to merge or take one short rework round. The two-hour wait ended
before that choice was recorded. The one-minute host load repeatedly rose above
6, so the required five-minute low-load window did not qualify. No package was
claimed, and no teardown was needed.

The existing invitation test passed twice, with 8 tests in each run. It checks the
401 message and the return path in the website component; it does not replace the
packaged journey.

- Typecheck: PASS.
- Event catalogue check: PASS.
- Knip: PASS, with two existing ignore hints.
- Changelog check: PASS.
- Markdown lint: PASS.
- Public privacy and secret scans: PASS.
- Draft PR CI: PASS. Test and image jobs were skipped for the receipt-only commit.

No screenshots or live result files were created. The latest safe summary is in
[results.json](results.json).
