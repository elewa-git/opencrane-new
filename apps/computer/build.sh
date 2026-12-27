#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p .state
push_registry=${COMPUTER_PUSH_REGISTRY:-127.0.0.1:15001}
forwarder_pid=
command_pid=

stop_child() {
  child_pid=$1
  if [ -z "$child_pid" ]; then return; fi
  kill "$child_pid" 2>/dev/null || true
  attempt=0
  while kill -0 "$child_pid" 2>/dev/null && [ "$attempt" -lt 20 ]; do
    sleep 0.1
    attempt=$((attempt + 1))
  done
  kill -KILL "$child_pid" 2>/dev/null || true
  wait "$child_pid" 2>/dev/null || true
}

cleanup() {
  trap '' TERM INT
  stop_child "$forwarder_pid"
  stop_child "$command_pid"
}

# Wait for long commands asynchronously so shell signals interrupt the wait immediately.
run() {
  exec 3<&0
  "$@" <&3 &
  command_pid=$!
  exec 3<&-
  wait "$command_pid"
  command_pid=
}

trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
if [ -z "${COMPUTER_PUSH_REGISTRY:-}" ]; then
  registry_ip=$(docker inspect k3d-ocn-registry \
    --format '{{with index .NetworkSettings.Networks "k3d-ocn"}}{{.IPAddress}}{{end}}')
  if [ -z "$registry_ip" ]; then
    printf '%s\n' 'The k3d registry is not attached to the k3d-ocn network.' >&2
    exit 1
  fi
  node test/qualification/image/registry-forwarder.mjs "$registry_ip" 5000 15001 &
  forwarder_pid=$!
  ready=0
  for attempt in $(seq 1 100); do
    if curl --max-time 1 -fsS "http://$push_registry/v2/" -o /dev/null; then
      ready=1
      break
    fi
    sleep 0.2
  done
  if [ "$ready" -ne 1 ]; then
    printf '%s\n' 'The local registry forwarder did not become ready.' >&2
    exit 1
  fi
fi
computer_base=${COMPUTER_BASE:-$push_registry/opencrane/s035@sha256:6fe29bfc4455f19601bbca9e3cffa998fed57632484bb3a624a8da69beecee47}
# These are build tools and data only; neither is copied into the runtime.
run curl -fsSL https://github.com/anchore/syft/releases/download/v1.54.0/syft_1.54.0_linux_amd64.tar.gz -o .state/syft.tar.gz
printf '%s\n' '54a87372498168b2d033e876fd41fa4e8035b872699e525a57046e1f2f09c860  .state/syft.tar.gz' | sha256sum -c -
tar -xzf .state/syft.tar.gz -C .state syft
run curl -fsSL https://raw.githubusercontent.com/spdx/license-list-data/v3.28.0/json/licenses.json -o .state/osi.json
printf '%s\n' 'f728c534d8bd1044fc515a2ddb2292be99559021d830bfa3281be0bcd36302ee  .state/osi.json' | sha256sum -c -
run docker build --build-context project=../.. --build-arg COMPUTER_BASE="$computer_base" \
  --target runtime -t ocn-computer-runtime .
run docker run --rm --network none \
  -v "$PWD/test:/app/test:ro" \
  --entrypoint node ocn-computer-runtime \
  --experimental-strip-types /app/test/qualification/codex/codex-mcp-wire.mjs > .state/codex-mcp-wire.json
run docker run --rm -i \
  -v "$PWD/src:/expected/src:ro" \
  -v "$PWD/../../libs/isolation/protection/src:/expected/protection:ro" \
  -v "$PWD/../../libs/models/routing/src/routing.ts:/expected/models-routing/routing.ts:ro" \
  -v "$PWD/../../libs/computers/private-callers/src/private-callers.ts:/expected/computers-private-callers/private-callers.ts:ro" \
  -v "$PWD/../../libs/events/agents/main/src/kinds.ts:/expected/events-agents/kinds.ts:ro" \
  -v "$PWD/../../libs/events/computers/control/src/stop-proof.ts:/expected/events-computers-control/stop-proof.ts:ro" \
  -v "$PWD/../../libs/events/conversations/turns/src/fields.ts:/expected/events-conversations-turns/fields.ts:ro" \
  -v "$PWD/../../libs/events/tools/catalogue/src/modes.ts:/expected/events-tools-catalogue/modes.ts:ro" \
  -v "$PWD/../../libs/protocol/gateway/src/refusal.ts:/expected/protocol-gateway/refusal.ts:ro" \
  -v "$PWD/../../libs/protocol/tools/call-status/src/frames.ts:/expected/protocol-tools-call-status/frames.ts:ro" \
  -v "$PWD/../../libs/events/digest/src/digest.ts:/expected/events-digest/digest.ts:ro" \
  -v "$PWD/../../libs/events/fields/src/fields.ts:/expected/events-fields/fields.ts:ro" \
  -v "$PWD/../../libs/events/conversations/reports/src/computer-report-type.ts:/expected/computer-report-type.ts:ro" \
  -v "$PWD/../../libs/events/conversations/reports/src/native.ts:/expected/events-conversations-reports/native.ts:ro" \
  -v "$PWD/../../libs/events/conversations/reports/src/bridge-failure-reason.ts:/expected/events-conversations-reports/bridge-failure-reason.ts:ro" \
  -v "$PWD/../../libs/events/conversations/reports/src/command-activity-label.ts:/expected/events-conversations-reports/command-activity-label.ts:ro" \
  -v "$PWD/../../libs/protocol/json/src/message-json.ts:/expected/message-json.ts:ro" \
  -v "$PWD/../../libs/events/tools/calls/src/tool-call.ts:/expected/events-tools-calls/tool-call.ts:ro" \
  -v "$PWD/../../libs/events/memory/text/src/memory-text.ts:/expected/events-memory-text/memory-text.ts:ro" \
  -v "$PWD/../../libs/events/files/src/file-delivery.ts:/expected/events-files/file-delivery.ts:ro" \
  -v "$PWD/../../libs/events/memory/recall/src/recall-receipt.ts:/expected/recall-receipt.ts:ro" \
  -v "$PWD/../../libs/events/memory/recall/src/memory-server-id.ts:/expected/memory-server-id.ts:ro" \
  -v "$PWD/../../libs/events/conversations/session/src/session-configuration.ts:/expected/events-conversations-session/session-configuration.ts:ro" \
  -v "$PWD/../../libs/events/conversations/session/src/session-configuration.types.ts:/expected/session-configuration.types.ts:ro" \
  --entrypoint /usr/bin/python3 ocn-computer-runtime - < test/contents.py
run .state/syft scan docker:ocn-computer-runtime -o syft-json=.state/sbom.syft.json -o spdx-json=.state/sbom.spdx.json
run docker run --rm -i --entrypoint /usr/bin/python3 ocn-computer-runtime - notices < collect-licences.py > .state/licence-evidence.json
run docker run --rm -i --entrypoint /usr/bin/python3 ocn-computer-runtime -c "$(cat test/qualification/image/notice-completeness.py)" < .state/licence-evidence.json
run python3 check-licences.py .state/sbom.syft.json .state/osi.json .state/licences.json .state/licence-evidence.json
run node --experimental-strip-types test/qualification/image/private-capabilities.mjs
# Qualify the tracked manifest before moving the release tag.
docker tag ocn-computer-runtime "$push_registry"/opencrane/computer:qualification
run docker push "$push_registry"/opencrane/computer:qualification
docker inspect "$push_registry"/opencrane/computer:qualification --format '{{index .RepoDigests 0}}' |
  sed "s|$push_registry/|k3d-ocn-registry:5000/|" > .state/image.txt
python3 - <<'PYTHON'
import json
from pathlib import Path
path = Path('sandbox-template.json')
template = json.loads(path.read_text())
template['spec']['podTemplate']['spec']['containers'][0]['image'] = Path('.state/image.txt').read_text().strip()
path.write_text(json.dumps(template, indent=2) + '\n')
PYTHON
run env COMPUTER_TEST_IMAGE=ocn-computer-runtime node --experimental-strip-types test/qualification/image/exec-host.mjs
run node test/run.mjs
run node test/qualification/private/private-turns.mjs
docker tag ocn-computer-runtime "$push_registry"/opencrane/computer:p2-1
run docker push "$push_registry"/opencrane/computer:p2-1
docker inspect ocn-computer-runtime --format '{{.Size}}' > .state/image-size.txt
