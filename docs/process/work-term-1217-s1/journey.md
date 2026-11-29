# Read-only terminal journey

Journey on a fresh dev stack: NOT RUN

The source checks are in progress. The required packaged journey will use secondary
slot 1, after CI approves the exact product commit. Slot 2 holds the pilot and is
excluded from this work.

## Required steps

1. Install the approved package in a fresh slot 1.
2. Sign in as a chat member and open the computer view.
3. Check the idle message at 1280 px and 390 px.
4. Ask the assistant to run a command that prints output.
5. See the masked command and output before it finishes, then its exit result and
   duration. Check both widths and save screenshots.
6. Check the existing refusal for someone who cannot read the chat.
7. Copy the screenshots and any failure logs, then remove the claimed stack.

The journey uses the local stand-in model to request a real command from Codex.
It checks command execution and the viewer, without calling a paid model.
