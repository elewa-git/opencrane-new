# Welcome entry contract

For people, read [README.md](README.md) first.

Sign-in, invitation acceptance and direct workspace visits read the saved next
step through `/api/onboarding/entry`. The workspace keeps the requested address
once setup is finished or skipped. The check retries a 425, or a 403 after
confirmed invitation acceptance. Fetch reads each temporary reply in full before
the next check, which also waits at least 300 ms. The original request signal
cancels body reads at the ten-second limit or when the page closes.

The [welcome screen contracts](../features/agents/welcome/README.robot.md)
describe survey progress, persona review and welcome chat.
