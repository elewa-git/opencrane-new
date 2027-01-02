# Personal onboarding routes and pages

Use the [route names](src/routes.ts) to register or request an operation.
Check the [entry reply](src/entry.ts) before selecting a page.
[Progress](../progress/README.robot.md) checks the saved survey separately.

## HTTP paths

Import `OnboardingRoute` from `@opencrane/protocol-agents-onboarding/routes`.
Use the `Revision` and `Receipt` patterns when registering routes. In Web, use
`personaRevisionPath` and `onboardingReceiptPath` with the original identifier.
Each helper encodes the identifier as a single path segment. Send no private text
or credentials in the URL.

## Entry

Import `onboardingEntrySchema` directly from
`@opencrane/protocol-agents-onboarding/entry`. The [account response](../../people/members/src/members.ts)
can name a pending survey or persona review from the same list of steps.

`onboardingEntrySchema` checks the `next` field in `GET /api/onboarding/entry`.
`SetupPage` lists the accepted values. Only `survey`, `persona`, `welcome`
and `workspace` are valid. The browser
maps those names to local addresses. It handles 204, 401 and 403 before
looking for a destination. A 403 just after a confirmed invitation can be
temporary, so the browser waits for membership in that case. [Entry tests](test/onboarding-entry.test.ts)
check all four names and reject arbitrary addresses.
