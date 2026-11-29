# Gateway web access receipt

## Fresh-install journey

Journey on a fresh dev stack: NOT RUN

Date: 29 November 2026. The requested environment is a fresh packaged install in
secondary slot 1, with browser checks at 1280 and 390 px.

The owner allowed real-model use, but this session has a fleet marker.
`requireFleetStandInProvider` in `infra/dev-stack/journey-guard.ts` refuses that
provider mode with **“Fleet tasks require the stand-in model”**. The existing guard
was checked before claiming a slot. The marker and guard were left in place.
This is a provider-mode refusal, not a refusal caused by missing image approvals.
No secondary slot was claimed and no package was prepared or installed.

| Required live step | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | Provider-mode guard |
| Fetch and summarise example.com with no domain list | NOT RUN | No live assistant journey |
| See that request in Activity at both widths | NOT RUN | No live assistant journey |
| Exclude example.com, repeat the request and read the assistant’s explanation | NOT RUN | No live assistant journey |

Real-model spend: **0 euro cents**. The standing allowance was not used.
The fresh-install journey remains required before merge.

## Source and image

The computer image was built from source commit
`525fbd143`. Its digest is
`sha256:5020d3d17595bf9772d0c5f2c88fc365a326d124cf82016c3d64a54709c3e59f`.
Every installed source hash matches that build. Later changes add tests, the
writable volume, image pins, settings diagnostics and this receipt; they do not
change the computer’s installed source. The last product commit before this
receipt is `95dfbe1f7`.

**PASS:** the image contains the command and the expected source. All 394 licence
entries passed: application packages use OSI-approved licences and the operating
system uses Debian main packages. All 104 required notice files are installed.
No runtime dependency was added.

**PASS:** both native computer tests passed twice on this image. They check model
request instructions and a real shell file exchange while direct shell sockets
remain blocked. They use a local stand-in model, not a paid provider.

**PASS:** a separate disposable container started with a read-only root and the
writable mounts from the packaged template. User 1001 could write and remove a
request in the new folder. The container was removed after copying its startup log.
This does not replace a fresh packaged installation.

## Settings screens with test responses

**PASS:** the production web build was opened in Playwright at both widths, using
test API responses. The screen loaded an empty domain list, saved
`other.example.org`, then cleared the list. It showed that an empty list allows
every domain. Neither width had horizontal overflow.

These are screen checks with test responses, not screenshots from a fresh install.
They do not prove a real model’s answer or a live gateway refusal.

| Setting | 1280 px | 390 px |
| --- | --- | --- |
| Empty list | [PNG](settings-unrestricted-1280.png) | [PNG](settings-unrestricted-390.png) |
| Restricted list | [PNG](settings-restricted-1280.png) | [PNG](settings-restricted-390.png) |

[Small screen result](settings-results.json).

## Own checks

No independent review was run. These are the builder’s own checks.

| Check | Result |
| --- | --- |
| Focused tests | PASS: 797 tests in 14 files, twice |
| Full web suite | PASS: 1,701 tests in 94 files |
| Changed web tests | PASS: 63 tests in 2 files, twice |
| Native computer tests | PASS: 2 tests, twice |
| Web typecheck after the final settings change | PASS |
| Full workspace typecheck | PASS |
| Computer typecheck after the last source change | PASS |
| Event catalogue and schemas | PASS: 176 event types |
| Whole-stream read check | PASS: two superseded reads removed |
| Knip | PASS; two existing configuration hints |
| Package licences and source hashes | PASS |
| Changed-file ESLint | PASS |
| Changelog and README checks | PASS |
| Markdown | PASS |
| Production web build | PASS; existing CSS and dependency warnings |

CI and both exact-commit package approvals remain pending. The fresh packaged
journey remains NOT RUN, as described above.

## Earlier failures and corrections

- The first event test failed because the organisation domain-setting event did
  not exist. It was committed before implementation.
- The old test computer could not start current source because its event package
  lacked the `memory-text` export. Its logs were copied before removal. A compatible
  image passed the native file-exchange and socket-refusal check.
- A completed file request was processed twice when its removal triggered a file
  watcher notification. The exchange test failed first; handling that notification
  fixed the cause.
- The old gateway route-count assertion expected eight routes. The new capability
  endpoint adds a ninth. The assertion now checks that endpoint’s path, audience
  and private backend too.
- The existing integration-search test counted every request. The Web access panel
  adds its own read, so the assertion now counts integration-list reads specifically.
- An existing workspace download test exceeded its unchanged five-second limit in
  the first full web run. Host load was above 30. Its timeout was left unchanged.
  A later full run with one worker and no other heavy check from this task
  passed all 1,701 tests, with unchanged timeouts. An intervening full run had
  passed 1,698 tests and timed out on the unchanged long-reply rendering test.
- A new diagnostic test first showed that the computer lost a nested network error
  code. The structured log now keeps bounded cause types and codes while omitting
  private error messages. That test passed twice after the fix.
- The TLS test gateway left its paired sockets open after a reply. All assertions
  passed but Vitest reported an unhandled `EPIPE`. The fixture now closes both
  sockets when either side closes or fails. A slow-page check also confirms that
  cancellation interrupts a response after its headers arrive.
- Two settings tests showed that failed reads and saves lost their diagnostic
  cause. The screen now logs only a fixed cause category or HTTP status. A failed
  save still requires reloading the saved list before another edit.
- The packaged template lacked writable storage for the new request folder. A
  test failed first against the read-only root setting. The template now mounts
  a small temporary volume there.

The two authorisation checks were also removed temporarily, one at a time.
Removing the domain check made the excluded-domain test fail with an allowed
connection. Removing the admin check made the settings test fail. Both checks were
restored before the normal gate runs. Adding an authorisation header to the website
request also made the credential-isolation assertion fail. That mutation was
restored too; no real credentials were used.

Raw logs and image-build captures remain outside the repository. Their filenames include
`native-startup.log`, `domain-mutation.log`, `admin-mutation.log`,
`header-mutation.log`, `changed-tests-initial.log`, `web-tests-final.log`,
`read-only-startup.log` and `computer-build-release.log`.

## Code cleanup

The shared domain schema validates events, API requests and the settings form.
The gateway owns capability issuance and admission together. Small transport,
file-exchange and turn-access functions keep those jobs separate. Cancelling a
turn reuses the existing access-removal path.

The superseded three-grant write API and its two whole-stream reads were removed.
Historical event readers remain so old data can still be replayed. Error records
keep bounded cause types and codes without private messages. No size limit was
raised and no runtime package was added.

The change has 994 added plus deleted shipped lines, counted from the branch’s
merge base. This includes runtime prompts, the Dockerfile, the writable-volume
configuration and package pins. Tests, READMEs and this receipt are excluded.
