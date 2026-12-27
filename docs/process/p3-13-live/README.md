# P3-13 secondary-stack live evidence

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › P3-13 secondary-stack live evidence

**Keeping assistant spending within limits**

Owner sets a spending ceiling → **Chat request reaches the ceiling** → Refusal remains after a reload

An organisation needs spending limits that still hold when someone reloads the page or the
system restarts. This record shows ceilings for a paying group and an assistant being tested
through real browser sign-ins, at desktop and phone widths.

Developers changing spending limits can compare their results with these screenshots and
pass receipts.

The fresh and plain startup journeys use real owner/member browser sessions and
the local model stub. Each ceiling refusal survives reload and appends a budget
denial without a reservation. See the [qualification receipt](../p3-13-budgets-evidence.md#final-pr-qualification).

| Startup | Width | Stub chat | Paying group | Assistant |
| --- | --- | --- | --- | --- |
| fresh | 1280px | [Chat](fresh-stub-chat-1280.png) | [Ceiling](fresh-paying_group-1280.png), [refusal](fresh-paying_group-refusal-1280.png) | [Ceiling](fresh-assistant-1280.png), [refusal](fresh-assistant-refusal-1280.png) |
| fresh | 390px | [Chat](fresh-stub-chat-390.png) | [Ceiling](fresh-paying_group-390.png), [refusal](fresh-paying_group-refusal-390.png) | [Ceiling](fresh-assistant-390.png), [refusal](fresh-assistant-refusal-390.png) |
| repeat | 1280px | [Chat](repeat-stub-chat-1280.png) | [Ceiling](repeat-paying_group-1280.png), [refusal](repeat-paying_group-refusal-1280.png) | [Ceiling](repeat-assistant-1280.png), [refusal](repeat-assistant-refusal-1280.png) |
| repeat | 390px | [Chat](repeat-stub-chat-390.png) | [Ceiling](repeat-paying_group-390.png), [refusal](repeat-paying_group-refusal-390.png) | [Ceiling](repeat-assistant-390.png), [refusal](repeat-assistant-refusal-390.png) |

The owner restores 20,000-cent monthly ceilings and a 5,000-cent daily cap through
the UI after fresh startup: [saved headroom](fresh-repeat-headroom-390.png).
Unknown Stop reservations remain held. Startup preserves these settings.

Sanitised PASS receipts: [fresh](fresh.log), [plain](repeat.log), [teardown](down.log).
Private service diagnostics and credentials are excluded.
