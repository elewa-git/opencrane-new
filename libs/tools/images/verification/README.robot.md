# Hosted image publisher checks

## Inputs, trust and evidence

The [input reader](../inputs/src/checks.ts) calls the
[image verifier](src/hosted-verification.ts) with the current image.
The fifth argument supplies the local command from [Ops](../../../../apps/ops/src/dispatcher/images/checks.ts).
The verifier still selects the checked binary, arguments and limits. It has no event writer.
Use `@opencrane/tools-images-verification/types` for the request, publisher record,
receipt evidence and reader. A partial publisher record can enter the verifier.
The strict check must accept the entire record before a file can be requested.
It accepts an operator trust snapshot separately from the image request. Trust names
one exact repository, a positive version, a PEM public key and a revocation flag.
The signature reader supplies a detached Cosign simple-signing payload and signature.
Cosign verifies that payload with the operator key. The verifier checks its exact
subject digest, repository and signature type before reading the manifest.
Only a single OCI manifest for a [supported platform](../../../events/tools/registration/src/platform.ts)
is accepted. OCI indexes,
foreign layers and other formats fail. Configuration and every layer must match their
size and SHA-256 digest. Candidate bytes are never executed or extracted.

The reader receives repository, resource and AbortSignal. It must limit bytes while
receiving them. This module also checks returned sizes, copies bytes and imposes a
one-second read deadline even if cancellation is ignored. The Ops worker reads
an operator-owned local bundle. It does not fetch candidate bytes from a registry.
Reviewed HTTPS destinations, address pinning, credentials and bounded streaming
remain prerequisites for connecting a real registry.
The signature can use up to 64 KiB. The manifest and configuration can each use 1 MiB.
The [scan contract](../contracts/README.robot.md#file-limits-and-refusals)
limits each layer to 32 MiB, the count to 64 and the total to 128 MiB.
The subprocess has a ten-second deadline and 64 KiB output limit. Its temporary files
are private, its environment excludes inherited credentials, and its output is discarded.
The verifier copies the configured Cosign binary into that private directory, checks
its pinned SHA-256 and runs only the checked copy. A success string from a replacement
program is unavailable, even if that program exits successfully.
`SIGSTORE_REKOR_PUBLIC_KEY` names the local operator key file. In Cosign 2.6.1 this
prevents the automatic TUF metadata download, including with an empty HOME.
`--offline` and `--insecure-ignore-tlog` disable transparency-log lookups. `--key`
still verifies the signature. No public trust service is needed.
Only complete, recognised signature rejection messages from an exit-1 process return
`signature_refused`. File errors and unknown errors return `verifier_unavailable`.
Subprocess output is inspected for that distinction but never returned or logged.

Evidence contains only image/platform, trust version, public-key fingerprint and trust
hash. `currentHostedVerification` must receive current operator trust before evidence
is used. Replacement, revocation, changed scope or a changed image invalidates it.
The verifier also repeats that check after reading bytes. Neither result is admission.
Signature and licence checks alone cannot admit an image. The saved result
also needs completed vulnerability and malware checks.

Tests fetch checksum-pinned Cosign 2.6.1 into `.tools` using `scripts/fetch-cosign.sh`.
[Cosign's licence](https://github.com/sigstore/cosign/blob/v2.6.1/LICENSE) is Apache-2.0.
The tests install no binary, dependency or bundled component in the runtime image.
Review the runtime binary and bundled notices before deployment.
Fixtures sign in memory with temporary keys. They save no private key.
The fake registry tests real Cosign verification, both architectures, refusals, byte
limits, outages, trust replacement and pending admission. They make no model calls.
The offline regression uses `strace` to block socket creation and record network calls
across every Cosign thread. It requires a valid signature to pass without any IPv4 or
IPv6 socket attempts. Install `strace` before running this test. CI installs it too.
It is test tooling only, licensed under LGPL-2.1-or-later, with no runtime image change.
The forged-success regression uses an executable that prints a success string. The
pin check refuses it before execution. A missing binary is unavailable, while a
wrong signing key is a real signature failure.
