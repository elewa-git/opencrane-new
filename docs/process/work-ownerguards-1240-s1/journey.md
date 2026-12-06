# First owner and invitation journey

## Result

**FAIL.** The fresh package accepted the first owner claim. At 390 px, the People
page already showed active owner access and the invitation action. The required
pending access message and “Check access” step did not appear, so the 1280 px
invitation and member steps were not run.

The failure capture stays in the private task receipt because the page shows a
test account email. Sanitised startup and service logs are also kept outside this
repository. The package was removed and slot 1 was released.

## Steps

1. Signed in as the first owner at 390 px and claimed the fresh package: **PASS**.
2. Opened People at 390 px and waited for the pending access message:
   **FAIL**. The page showed active access and “Invite people”.
3. Clicked “Check access”: **NOT RUN**.
4. Changed to 1280 px, created the first invitation, joined as the invited member,
   and checked ordinary-member refusal: **NOT RUN**.

The package used the stand-in model. The temporary sign-in app was removed from
the OpenCrane 2 Dev project after the run.
