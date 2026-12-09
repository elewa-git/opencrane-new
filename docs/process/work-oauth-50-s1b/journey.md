# Personal tool consent journey

Source: `acbd68df9464eebe9fabc75e4009f887511fee13`.

Journey on a fresh dev stack: NOT RUN after the turn-reader fix.
The accumulated wait limit for the one-journey and quiet-box rules was reached.
The initial run is recorded below, including its failure.
The live pilot in slot 2 is excluded and untouched.

## Fresh rerun after the fix

The source checks pass. The resource checks waited about 64 minutes before the first
claim and another 55 minutes for this rerun. Slot 1 was briefly free during the second
wait, but load rose or another task claimed it before the required quiet window ended.
The final check still found slot 1 busy, with one-minute load above 19.
The normal claim guard was retained throughout. No rerun slot was claimed.

| Updated source | Result |
| --- | --- |
| Browser journey at 1280 px | NOT RUN |
| Browser journey at 390 px | NOT RUN |
| Initial owned stack teardown | PASS |

[Small result summary](results.json) records the source, verdicts and line count.
Live qualification remains required before merge. The checks below do not replace it.

## Checks before startup

| Check | Result |
| --- | --- |
| New consent test first, with missing route failure observed | PASS |
| Backend regression checks: 144 tests | PASS |
| Final changed tests, twice: consent, profile status and callback validation | PASS |
| Full web suite: 101 files, 1,741 tests, two workers | PASS |
| Local TLS harness checks, twice: 9 tests | PASS |
| Root typecheck and current server typecheck | PASS |
| Event catalogue: 179 types | PASS |
| Whole-stream reads: 303 known, 5 rebuild; no added reads | PASS |
| Knip, changed-file ESLint, dependency rules and README checks | PASS |
| Changelog check, Markdown check and clean diff | PASS |
| Production website build | PASS |
| Read-only restore callback guard and HEAD refusal, twice | PASS |
| OAuth identity and credential-copy refusals: 30 tests, twice | PASS |
| Concurrent account and assistant reads: 34 tests, then 37 with the consent routes | PASS |
| Final small-reader regression tests, twice: 3 tests | PASS |
| Browser journey driver typecheck | PASS |
| Public privacy check and secret scan before push | PASS |

The build retains existing Mermaid and CommonJS warnings. No new dependency was added.
The local provider uses existing Fastify, jose and the shared TLS fixture.

## What was cleaned up

The routes share the protocol schemas, encrypted cookie format, account reader,
credential broker and existing OAuth lifecycle functions. Consent, callback,
completion and local revoke each call the existing command for that change.
Separate files hold route handling, the private handoff and lifecycle calls.
Moving the dependency type to the shared route options avoids an import cycle.
The callback data type is shared, and fixed route replies use named values.
Completion validates its body before returning a cancelled status.
The restore guard treats the provider callback as a write, and HEAD cannot run it.
OAuth account fields reuse the bearer credential filter before they can enter an event.
The website replaces the key form with consent when the server uses OAuth.
Turn preparation shares the existing small assistant reader. It loads the selected
account and assistant creation together, and checks both before offering a tool.

Shipped code: 739 added and deleted lines, including the local runtime provider
fixtures. Unit tests, the browser test driver, documents and this receipt are excluded.

## Initial fresh run

Source: `6b3faa4d19fcb5bff9c6978cb8055b5852ed6317`. Result: FAIL.

Slot 1 was free and the one-minute load stayed below 8 for 198 seconds before
the claim at 08:56 UTC on 9 December 2026. The stack started from empty data.
Its built-in checks reached the browser journeys, then the members replay command
hit its existing 60-second limit. Services remained healthy. The startup check is FAIL.
The timeout was not changed and no guard was bypassed.

The focused browser journey used real application sign-in and a local OAuth provider.
The provider had no third-party accounts. The guarded local transport retained the
production address and TLS checks. The free model requested the actual local tool.

At 1280 px, the browser reviewed read scopes, cancelled, returned with no connection,
then approved consent and saw Connected after reloading My tools. An earlier run
received the tool's quote but stopped on an incorrect accessible button name in the
driver. After correcting that name, the repeated run returned no quote. The 390 px
journey was NOT RUN.

A diagnostic confirmed that the account was selected and the assistant was allowed.
That read took 994 ms. Chat has an existing one-second tool-list limit, and the server
recorded a failed tool-list build. Tests then reproduced the serial reads and repeated
assistant history read. The fix reuses the incremental assistant reader and loads
these independent facts together. It does not extend the deadline or add a retry.

The latest 20 service logs were copied before teardown. Raw files remain outside the
repository: `startup.log`, `last-error.log`, `qualification-failure.log`,
`oauth-journey.log`, `oauth-diagnose.log` and `models-container.log`.
The fixture was stopped and `down.sh --id 1` completed successfully.

| Initial desktop evidence | Screenshot |
| --- | --- |
| Read scopes before leaving the application | [Scopes](initial/scopes-1280.png) |
| Local provider consent | [Provider](initial/provider-1280.png) |
| Cancellation leaves no connection | [Cancelled](initial/cancelled-1280.png) |
| Saved account and Connected status | [Connected](initial/connected-1280.png) |
| Repeated chat returned no quote | [Failed chat](initial/failed-1280.png) |

## Work log

1. Added and committed the failing consent route test before product code.
2. Wired the existing personal lifecycle and account selection into authenticated routes.
3. Shared the browser message shapes and corrected OAuth profile status.
4. Tested callback refusal, cancellation, lost activation replies, local revoke and
   membership removal, then fixed the causes.
5. Prepared the guarded local provider and browser journey for a fresh secondary stack.
6. Saved the initial failure, then pinned and removed unnecessary serial assistant reads.
7. Repeated the changed tests, passed the gates and waited for a fresh rerun within the limit.
