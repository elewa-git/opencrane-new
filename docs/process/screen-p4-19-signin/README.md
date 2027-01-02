# Sign-in card screen receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Sign-in card screen receipt

**Joining an organisation**

Open the sign-in page → **Continue to sign in** → Return to the application

A person's first view of the application may be its sign-in card, with or without an
invitation. These captures record the card when it is ready, handing over to sign-in and
explaining a rejected attempt. All three states passed their browser checks at desktop and
phone widths.

Reviewers use the results to confirm that the layout, keyboard cancellation and failure
message work with simulated replies. A fresh installation sign-in has not been run.

These captures use intercepted sign-in replies and reduced motion. They do not use a development stack.
The browser checked a centred card at 1280px, 16px phone gutters, no horizontal overflow, 44px controls, focus, one polite failure status, Enter and Space cancellation, and the 2.5-second redirect.

| Screen | Result | Captures |
| --- | --- | --- |
| Ready, plain and invited | PASS | ONB-01 and ONB-01-invited, 1280px and 390px |
| Handing off | PASS | ONB-02, 1280px and 390px |
| Rejected, three reasons | PASS | ONB-03-organisation, unavailable and rejected, 1280px and 390px |

The captures show the browser layout and intercepted behaviour. A fresh-install sign-in journey is NOT RUN.
