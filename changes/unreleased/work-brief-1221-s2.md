Assistants can fetch HTTPS pages and downloads through the organisation’s gateway
using a supervised shell command. Owners and admins can set an exact domain list
in Organisation settings → Integrations → Web access. A blank list allows every
domain. The assistant names the gateway when describing web access and explains
authorisation refusals in plain words.
Private Memory turns keep web access disabled. The Web access settings buttons
are at least 44 px high.
Computers start cleanly after a container restart keeps their supervisor identity
file. A concurrent second supervisor is still refused.
Packaged computers now mount the web command's temporary storage, so startup does
not try to create it on a read-only filesystem.
The application package checks the current gateway instructions against their
reviewed source hashes before approving an install.

Web fetches now report full or failed reply storage and remove partial writes. Stored
replies stay within the computer's temporary volume, and a waiting fetch runs when
one of the four active fetches finishes. The shell can read replies owned by the bridge, which removes them after one minute.
