# File and image part scanner

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › File and image part scanner

**Checking files for viruses**

Choose a file to upload → **Scan it for viruses** → Save the clean file

## What this is

A file from a colleague or supplier can carry a virus without anyone knowing. OpenCrane
checks each upload here before storing it. The same scanner also checks the files inside
container images, the packages that programs run from.

## Where it fits

The server sends uploaded files for scanning and stores only those with a clean result,
while a private worker uses the scanner to gather evidence about an image.

```mermaid
flowchart LR
  packaging["GitHub packaging job<br/>github.com"] -->|approves current signature bytes and image| clamav["infra/clamav<br/>virus scanner"]
  stack["infra/dev-stack<br/>local OpenCrane"] -->|fetches the approved package| clamav
  package["infra/package<br/>packaged installation"] -->|starts and refreshes the private service| clamav
  server["apps/server<br/>file uploads"] <-->|file bytes, verdict and list date over HTTPS| launcher
  worker["Private image worker"] -->|supplies the saved attempt| walk["Ops image walk"]
  walk -->|checks bounded files through HTTPS| launcher
  worker -->|claims the scan| catalogue["Tool catalogue"]
  worker -->|submits proof| writer["Ops image writer"]
  writer -->|checks the current attempt| catalogue
  launcher["separate HTTPS service"] -->|limits requests and checks caller passes| clamav
```

### Business logic

- An infected file or an unfinished scan is refused, and the upload stays out of storage.
- If the last virus list check was at least 24 hours ago, a member can still upload a clean
  file and sees a warning. Screenshots, assistant files and image parts need a current list.
- An image fails if any regular file in a supplied layer cannot be read or scanned
  completely.
- A complete image scan does not approve the image for use. Separate signature,
  vulnerability and licence checks are still needed.
- A new virus list is prepared for review while the running scanner keeps its approved one.
- After a lost reply, the image worker looks up the saved claim or result before doing
  anything else. This avoids blindly repeating the scan.

<details>
<summary>Technical details</summary>

This package runs [ClamAV](../../GLOSSARY.md#clamav-virus-scanner), a virus scanner,
for files uploaded to OpenCrane and bounded parts of container images. The server
accepts an upload only after an explicit clean result. The private [Ops image walk](../../apps/ops/src/dispatcher/images/image-walk.ts) checks
every regular file in every supplied layer, including files removed by later layers.
It ties the scan to one saved installation attempt and checks that no part is skipped
or repeated. It does not admit the image for use.

The Helm package runs the authenticated service with an approved signature set.
It verifies the database files and keeps scanning with the last approved virus list
if an update is late. The development adapter remains separate.
[apps/server](../../apps/server/README.md), the back end, checks uploads with this
scanner before saving them in [MinIO](../../GLOSSARY.md#minio-file-storage).

</details>

## What it is responsible for

- Runs one fixed, reviewed version of ClamAV and its virus list, so neither changes without review.
- Runs without downloading programs or virus definitions at startup.
- Sets limits for file size, scan size and archive depth.
- Leaves out RAR scanning because its plug-ins are not open source; uploads also refuse RAR files.
- Prepares updated virus definitions separately for review, with hashes and verified dates.
- Checks that a packaged image contains exactly the reviewed virus definitions.
- Offers a separate launcher that keeps those files read-only and stops at database expiry.
- Scans bounded file bytes through that launcher and returns the loaded database facts.
- Checks separate service passes before receiving uploads or image parts over HTTPS.
- Refuses an image if any layer member cannot be read or scanned completely.
- Limits open connections and active requests, refusing excess work without a waiting list.
- Keeps the original scanner code from the earlier version of OpenCrane, with its licence, for reference.

## Processes it handles

1. **A person uploads a file.** The server saves it only if the scan finds no malware.
   If the last update check was at least 24 hours ago, the member sees a warning.
   Screenshots, assistant files and image parts still require a current virus list.
2. **The scan finds a virus or cannot finish.** The server refuses the file and leaves it out of storage.
3. **An operator updates the virus list.** The refresh script prepares a separate
   candidate and records when the complete virus list was checked successfully.
   The running scanner keeps its current list until a reviewed image replaces it.
4. **The scheduled packaging job checks an image.** It downloads and verifies virus
   definitions, checks the image and licences, then publishes approval in its output.
   The package checks the approval against the exact source commit of a successful
   run on github.com. A running package uses the latest approval from `main`.
5. **The separate launcher starts a scanner.** It checks the approved files again,
   starts only that set, and stops it 24 hours after its verified update check.
6. **A trusted process requests a scan.** The launcher copies the bounded bytes, checks
   their hash and size, and sends them to its own daemon. It checks database age
   and the running container before and after the scan. Results last at most two minutes.

7. **The scanner checks a file.** The route accepts only image-worker passes.
   The [client](../../libs/tools/images/malware/README.md) checks the returned
   hash, size, silo, server, attempt, platform, image and scanner digests.
   It checks the bytes again before using the reply.
8. **The worker checks the saved attempt before and after scanning.** It verifies
   image hashes and scans every regular file in private, counting sparse file sizes.
   Links, unsafe paths, nested archives, hidden RAR files and incomplete scans fail.
   The image, scanner and attempt must still match when the worker uses the result.
9. **The private worker saves a complete result.** It claims the saved attempt
   in the event log before preparing image bytes. It checks the saved attempt,
   scanner list and every part again before asking the
   [Ops writer](../../apps/ops/src/dispatcher/images/image-admission-writer.ts) to save one
   image result. The result also needs separate signature, vulnerability and licence
   checks. A second worker reads the saved claim and cannot scan that attempt.
   After a lost reply, a restarted worker reads the claim or saved result before
   doing anything else. The background worker schedules checks from saved attempts
   when trusted image files and scanner settings are available. Image use stays closed.

## How to run or test it

The development stack builds and starts the local ClamAV daemon and an authenticated
HTTPS service. The service uses development scan facts and does not replace the
reviewed scanner release required for production. Upload tests use the same
Linux amd64 image in a temporary container. The build downloads the exact image
without attached build records that the registry mirror may lack. Refresh prepares
files for review and does not change an already running scanner. Its `signatures.json` file records database versions,
build dates, hashes and the successful update-check time. Unchanged files keep their
original build dates. A failed refresh removes the previous candidate record.
This file is evidence for review; it does not authorise uploads or image admission.

The verifier's inputs, checks and limits are in
[README.robot.md](README.robot.md#packaging-evidence).

The separate launcher keeps ClamAV inside its own container, with no host port
or database mount. ClamAV uses a bounded, memory-only temporary directory for
scan work. It does not run FreshClam or offer a reload command. Its
readiness check refuses expired databases; restarting never makes them newer.
Startup shares one time limit across all Docker calls, so a slow Docker service
cannot give each step a fresh allowance. Cleanup has its own limit.
Each scan shares one minute across its checks and byte transfer. Failed or cancelled
scans immediately retire the handle and stop its containers, including other pending scans.
The failed request waits for container cleanup, even if its Docker client never closes.
This confirms that a remote scan has stopped before the ownership record is removed.
Failed removal keeps that record and blocks reuse. No file bytes or raw scanner
replies are saved or returned.
The separate HTTPS wrapper checks the caller's service, silo and request before
asking for file bytes. It reserves room for each request before checking the pass
and refuses excess requests immediately. It also limits connections before TLS starts.
Its response binds the result to that file or image part and connection.
A copied result grants nothing. The service rechecks the caller's pass before replying.
Image requests also require a current list. Upload callers check the reply before storage and keep
the same file identity when retrying, with a new request each time. Deployed service
startup and key rotation still need qualification.
The package trusts the successful GitHub run for the exact commit and checks the
file hashes recorded by that run. There is no separate signature on the approval
file. The upload server checks the approved virus list digest in each reply. It can
accept both approved lists briefly while the package replaces the scanner.

The upload fixture and its inputs are in
[README.robot.md](README.robot.md#real-upload-consumer-fixture).

If updater cleanup fails, the directory stays locked to prevent another updater
from changing the same files. An operator must confirm the updater has stopped
before removing the lock, as described in [README.robot.md](README.robot.md).

```sh
infra/dev-stack/up.sh
nice -n 10 npm test -- apps/server/test/files/delivery/upload.test.ts
infra/clamav/refresh.sh /absolute/scratch/candidate-signatures
```

## Folders

| Folder | What it does |
| --- | --- |
| [upstream](upstream/README.md) | Keeps the earlier scanner code and its licence for reference. |

## Where to read more

- [README.robot.md](README.robot.md): image details and virus list updates.
- [Reviewed image licences](LICENCES.md): notices for parts bundled in the image.
- [apps/server](../../apps/server/README.md): the upload feature.
- [Upload API](../../docs/architecture/upload-api.md): request and response rules.
