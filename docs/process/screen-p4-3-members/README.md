# Members screen receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Members screen receipt

**Managing organisation members**

Open the organisation → **Browse or search members** → Open the groups list

An organisation needs a readable list of its members, even when results are loading, out of
date or unavailable. This record shows those states on the members screen at desktop and
phone widths. The visual checks passed with simulated data, including the removal of names
and emails after access was lost.

Reviewers use the pictures to compare the screen with its design, noting that last activity
is unavailable, invitations and member actions are absent, and the member detail screen was
outside this part.

The capture command opens built pages with intercepted reads. It starts no dev stack.
Each state has a 1280px and 390px image: loading, current, Load more, no matches,
stale rows, first failure and access loss. The browser check found no overflow or
control smaller than 44px. It also checked that names and emails disappear after 403.

The list frames were adapted to current data: Last active says “Not available yet”.
Invite and member actions are absent. Member rows stay unlinked until the detail
screen is built. Only a current server count is shown. Groups still open through
`?tab=groups`; the group count is hidden because that read supplies no current total.

Visual capture: PASS. Member detail and its access states: NOT RUN in this part.
