ARG COMPUTER_BASE=127.0.0.1:5001/opencrane/s035@sha256:6fe29bfc4455f19601bbca9e3cffa998fed57632484bb3a624a8da69beecee47
ARG COMPUTER_APT_BASE=computer-apt-fallback
FROM mirror.gcr.io/library/node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS npm-tools
FROM npm-tools AS launcher-build
# Stop slow package downloads even when a connection stays active.
RUN printf '%s\n' \
    'Acquire::http::Timeout "30";' \
    'Acquire::https::Timeout "30";' \
    'Acquire::Retries "5";' \
    'APT::Update::Error-Mode "any";' \
    > /etc/apt/apt.conf.d/80-opencrane-network
RUN sed -i 's|http://deb.debian.org/debian-security|http://snapshot.debian.org/archive/debian-security/20261001T000000Z|; s|http://deb.debian.org/debian$|http://snapshot.debian.org/archive/debian/20261001T000000Z|' /etc/apt/sources.list.d/debian.sources && \
    timeout -v -k 10s 25m apt-get -o Acquire::Check-Valid-Until=false update -qq && \
    timeout -v -k 10s 25m apt-get install -y --no-install-recommends gcc libc6-dev
COPY tool-user.c /tmp/tool-user.c
RUN gcc -O2 -Wall -Wextra -Werror -o /tool-user /tmp/tool-user.c
FROM launcher-build AS process-protection-build
COPY --from=project libs/isolation/protection/src/runner-protection.c /tmp/runner-protection.c
RUN gcc -shared -fPIC -Wall -Wextra -Werror -I/usr/local/include/node \
    -o /runner-protection.node /tmp/runner-protection.c
# The pinned base image supplies Codex and the native launcher that applies seccomp.
FROM ${COMPUTER_BASE} AS computer-apt-fallback
USER root
# Stop slow package downloads even when a connection stays active.
RUN printf '%s\n' \
    'Acquire::http::Timeout "30";' \
    'Acquire::https::Timeout "30";' \
    'Acquire::Retries "5";' \
    'APT::Update::Error-Mode "any";' \
    > /etc/apt/apt.conf.d/80-opencrane-network
RUN sed -i 's|http://deb.debian.org/debian-security|http://snapshot.debian.org/archive/debian-security/20261001T000000Z|; s|http://deb.debian.org/debian$|http://snapshot.debian.org/archive/debian/20261001T000000Z|' /etc/apt/sources.list.d/debian.sources
COPY apt.lock /tmp/apt.lock
COPY collect-licences.py /tmp/collect-licences.py
RUN timeout -v -k 10s 25m apt-get -o Acquire::Check-Valid-Until=false update -qq && \
    xargs timeout -v -k 10s 25m apt-get install -y --no-install-recommends < /tmp/apt.lock && \
    sed 's/20261001T000000Z/20261002T000000Z/g' /etc/apt/sources.list.d/debian.sources > /etc/apt/sources.list.d/inherited.sources && \
    timeout -v -k 10s 25m apt-get -o Acquire::Check-Valid-Until=false update -qq && \
    mkdir -p /usr/share/opencrane && \
    python3 /tmp/collect-licences.py apt > /usr/share/opencrane/apt-packages.json && \
    rm -rf /var/lib/apt/lists/* /tmp/apt.lock /tmp/collect-licences.py /etc/apt/sources.list.d/inherited.sources /lifecycle /desktop && \
    find /spike -maxdepth 1 -type f -delete
COPY --from=launcher-build /tool-user /usr/local/bin/tool-user
FROM ${COMPUTER_APT_BASE} AS runtime
ARG SOURCE_REVISION
LABEL org.opencontainers.image.revision="$SOURCE_REVISION"
# Share only process protection with the server. The probes use the same native module.
COPY --from=project libs/isolation/protection/package.json /app/libs/isolation/package.json
COPY --from=project LICENSE /app/libs/isolation/LICENSE
COPY --from=project libs/isolation/protection/src/service-protection.ts \
    libs/isolation/protection/src/service-protection.types.ts \
    libs/isolation/protection/src/runner-protection.ts \
    libs/isolation/protection/src/protection-failure.ts /app/libs/isolation/src/
COPY --from=project scripts/private-memory-qualification/private-processes.ts \
  /scripts/private-memory-qualification/private-processes.ts
COPY --from=project scripts/private-memory-qualification/container-probe.ts \
  /scripts/private-memory-qualification/container-probe.ts
COPY --from=project scripts/private-memory-qualification/bridge-check.ts \
  /scripts/private-memory-qualification/bridge-check.ts
COPY --from=project scripts/private-memory-qualification/proxy-check.ts \
  /scripts/private-memory-qualification/proxy-check.ts
COPY --from=project scripts/private-memory-qualification/supervisor-check.ts \
  /scripts/private-memory-qualification/supervisor-check.ts
COPY --from=project scripts/private-memory-qualification/live-inventory-probe.ts \
  /scripts/private-memory-qualification/live-inventory-probe.ts
COPY --from=project scripts/private-memory-qualification/native-process-proof.ts \
  /scripts/private-memory-qualification/native-process-proof.ts
COPY --from=project scripts/private-memory-qualification/native-checks.ts \
  /scripts/private-memory-qualification/native-checks.ts
COPY --from=project scripts/private-memory-qualification/persistence-tools.types.ts \
  /scripts/private-memory-qualification/persistence-tools.types.ts
COPY --from=project scripts/private-memory-qualification/native-persistence-request.ts \
  /scripts/private-memory-qualification/native-persistence-request.ts
COPY --from=project scripts/private-memory-qualification/native-persistence.ts \
  /scripts/private-memory-qualification/native-persistence.ts
COPY --from=project apps/computer/src/codex/private-codex.ts \
  /apps/computer/src/codex/private-codex.ts
COPY --from=process-protection-build /runner-protection.node \
  /app/libs/isolation/src/runner-protection.node
RUN ln -s /app/libs/isolation/src/runner-protection.node \
    /scripts/private-memory-qualification/runner-protection.node
COPY requirements.lock /tmp/requirements.lock
RUN python3 -m venv /opt/python && /opt/python/bin/pip install --no-compile --no-cache-dir --require-hashes -r /tmp/requirements.lock && \
    rm /tmp/requirements.lock && rm -rf /opt/python/lib/python3.11/site-packages/pip* /opt/python/lib/python3.11/site-packages/setuptools* /opt/python/lib/python3.11/site-packages/pkg_resources
# Keep login shells on the same Python environment as direct commands.
RUN printf 'export PATH="/opt/python/bin:$PATH"\n' > /etc/profile.d/opencrane-python.sh
# No installed caller uses lxml.isoschematron; these two stylesheets have no licence.
RUN rm /opt/python/lib/python3.11/site-packages/lxml/isoschematron/resources/xsl/RNG2Schtrn.xsl \
       /opt/python/lib/python3.11/site-packages/lxml/isoschematron/resources/xsl/XSD2Schtrn.xsl
RUN find /opt /usr -type d -name __pycache__ -prune -exec rm -rf {} + && \
    rm -rf /tmp/node-compile-cache /workspace && ln -s /home/agent/workspace /workspace && \
    mkdir -p /run/executor /home/tool
ENV PYTHONDONTWRITEBYTECODE=1 NODE_DISABLE_COMPILE_CACHE=1
WORKDIR /app
COPY runtime-package.json package.json
COPY runtime-package-lock.json package-lock.json
RUN --mount=from=npm-tools,source=/usr/local/lib/node_modules/npm,target=/tmp/npm \
    node /tmp/npm/bin/npm-cli.js ci --omit=dev --ignore-scripts && rm -rf /root/.npm
# Resolve the native runner's import from /scripts using the checked runtime package.
RUN mkdir -p /scripts/node_modules/@opencrane && \
    ln -s /app/libs/isolation /scripts/node_modules/@opencrane/isolation-protection && \
    ln -s /app/node_modules/zod /scripts/node_modules/zod
COPY --from=project LICENSE /app/LICENSE
# Copy shared routing and caller checks without adding server dependencies to the image.
COPY --from=project libs/models/routing/package.json /app/libs/models-routing/package.json
COPY --from=project LICENSE /app/libs/models-routing/LICENSE
COPY --from=project libs/models/routing/src/routing.ts /app/libs/models-routing/src/routing.ts
COPY --from=project libs/computers/private-callers/package.json /app/libs/computers-private-callers/package.json
COPY --from=project LICENSE /app/libs/computers-private-callers/LICENSE
COPY --from=project libs/computers/private-callers/src/private-callers.ts /app/libs/computers-private-callers/src/private-callers.ts
# Share only the entry points for assistant kinds, turns, tool modes and approval messages.
COPY --from=project libs/events/agents/main/package.json /app/libs/events-agents/package.json
COPY --from=project libs/events/computers/control/package.json /app/libs/events-computers-control/package.json
COPY --from=project LICENSE /app/libs/events-agents/LICENSE
COPY --from=project LICENSE /app/libs/events-computers-control/LICENSE
COPY --from=project libs/events/agents/main/src/kinds.ts /app/libs/events-agents/src/kinds.ts
COPY --from=project libs/events/computers/control/src/stop-proof.ts /app/libs/events-computers-control/src/stop-proof.ts
COPY --from=project libs/events/conversations/turns/package.json /app/libs/events-conversations-turns/package.json
COPY --from=project LICENSE /app/libs/events-conversations-turns/LICENSE
COPY --from=project libs/events/conversations/turns/src/fields.ts /app/libs/events-conversations-turns/src/fields.ts
COPY --from=project libs/events/tools/calls/package.json /app/libs/events-tools-calls/package.json
COPY --from=project LICENSE /app/libs/events-tools-calls/LICENSE
COPY --from=project libs/events/tools/calls/src/tool-call.ts /app/libs/events-tools-calls/src/tool-call.ts
COPY --from=project libs/events/tools/catalogue/package.json /app/libs/events-tools-catalogue/package.json
COPY --from=project LICENSE /app/libs/events-tools-catalogue/LICENSE
COPY --from=project libs/events/tools/catalogue/src/modes.ts /app/libs/events-tools-catalogue/src/modes.ts
COPY --from=project libs/protocol/gateway/package.json /app/libs/protocol-gateway/package.json
COPY --from=project LICENSE /app/libs/protocol-gateway/LICENSE
COPY --from=project libs/protocol/gateway/src/refusal.ts /app/libs/protocol-gateway/src/refusal.ts
COPY --from=project libs/protocol/tools/call-status/package.json /app/libs/protocol-tools-call-status/package.json
COPY --from=project LICENSE /app/libs/protocol-tools-call-status/LICENSE
COPY --from=project libs/protocol/tools/call-status/src/frames.ts /app/libs/protocol-tools-call-status/src/frames.ts
COPY --from=project libs/events/fields/src/fields.ts /app/libs/events-fields/src/fields.ts
# Validate deeply nested messages with the same reader used by Protocol.
COPY --from=project libs/events/conversations/reports/package.json /app/libs/events-conversations-reports/package.json
COPY --from=project libs/protocol/json/package.json /app/libs/protocol-json/package.json
COPY --from=project LICENSE /app/libs/events-conversations-reports/LICENSE
COPY --from=project LICENSE /app/libs/protocol-json/LICENSE
COPY --from=project libs/events/conversations/reports/src/computer-report-type.ts /app/libs/events-conversations-reports/src/computer-report-type.ts
COPY --from=project libs/events/conversations/reports/src/native.ts /app/libs/events-conversations-reports/src/native.ts
COPY --from=project libs/events/conversations/reports/src/bridge-failure-reason.ts /app/libs/events-conversations-reports/src/bridge-failure-reason.ts
COPY --from=project libs/events/conversations/reports/src/command-activity-label.ts /app/libs/events-conversations-reports/src/command-activity-label.ts
COPY --from=project libs/protocol/json/src/message-json.ts /app/libs/protocol-json/src/message-json.ts
# Share the event checks used by the computer through their separate entry points.
COPY --from=project libs/events/conversations/session/package.json /app/libs/events-conversations-session/package.json
COPY --from=project LICENSE /app/libs/events-conversations-session/LICENSE
COPY --from=project libs/events/memory/recall/package.json /app/libs/events-memory-recall/package.json
COPY --from=project LICENSE /app/libs/events-memory-recall/LICENSE
COPY --from=project libs/events/digest/package.json /app/libs/events-digest/package.json
COPY --from=project LICENSE /app/libs/events-digest/LICENSE
COPY --from=project libs/events/digest/src/digest.ts /app/libs/events-digest/src/digest.ts
COPY --from=project libs/events/fields/package.json /app/libs/events-fields/package.json
COPY --from=project LICENSE /app/libs/events-fields/LICENSE
COPY --from=project libs/events/fields/src/ids.ts /app/libs/events-fields/src/ids.ts
COPY --from=project libs/events/memory/text/package.json /app/libs/events-memory-text/package.json
COPY --from=project LICENSE /app/libs/events-memory-text/LICENSE
COPY --from=project libs/events/memory/text/src/memory-text.ts /app/libs/events-memory-text/src/memory-text.ts
COPY --from=project libs/events/conversations/session/src/session-configuration.ts /app/libs/events-conversations-session/src/session-configuration.ts
COPY --from=project libs/events/files/package.json /app/libs/events-files/package.json
COPY --from=project LICENSE /app/libs/events-files/LICENSE
COPY --from=project libs/events/files/src/file-delivery.ts /app/libs/events-files/src/file-delivery.ts
COPY --from=project libs/events/memory/recall/src/recall-receipt.ts /app/libs/events-memory-recall/src/recall-receipt.ts
COPY --from=project libs/events/memory/recall/src/memory-server-id.ts /app/libs/events-memory-recall/src/memory-server-id.ts
COPY --from=project libs/events/conversations/session/src/session-configuration.types.ts /app/libs/events-conversations-session/src/session-configuration.types.ts
# Node 22 strips TypeScript outside node_modules; use the same link as a workspace install.
RUN mkdir -p /app/node_modules/@opencrane && \
    ln -s ../../libs/models-routing /app/node_modules/@opencrane/models-routing && \
    ln -s ../../libs/computers-private-callers /app/node_modules/@opencrane/computers-private-callers && \
    ln -s ../../libs/isolation /app/node_modules/@opencrane/isolation-protection && \
    ln -s ../../libs/events-agents /app/node_modules/@opencrane/events-agents && \
    ln -s ../../libs/events-computers-control /app/node_modules/@opencrane/events-computers-control && \
    ln -s ../../libs/events-conversations-turns /app/node_modules/@opencrane/events-conversations-turns && \
    ln -s ../../libs/events-tools-calls /app/node_modules/@opencrane/events-tools-calls && \
    ln -s ../../libs/events-tools-catalogue /app/node_modules/@opencrane/events-tools-catalogue && \
    ln -s ../../libs/protocol-gateway /app/node_modules/@opencrane/protocol-gateway && \
    ln -s ../../libs/protocol-tools-call-status /app/node_modules/@opencrane/protocol-tools-call-status && \
    ln -s ../../libs/events-conversations-reports /app/node_modules/@opencrane/events-conversations-reports && \
    ln -s ../../libs/protocol-json /app/node_modules/@opencrane/protocol-json && \
    ln -s ../../libs/events-digest /app/node_modules/@opencrane/events-digest && \
    ln -s ../../libs/events-fields /app/node_modules/@opencrane/events-fields && \
    ln -s ../../libs/events-memory-text /app/node_modules/@opencrane/events-memory-text && \
    ln -s ../../libs/events-files /app/node_modules/@opencrane/events-files && \
    ln -s ../../libs/events-conversations-session /app/node_modules/@opencrane/events-conversations-session && \
    ln -s ../../libs/events-memory-recall /app/node_modules/@opencrane/events-memory-recall
# Codex starts a pipe connector; only the root supervisor starts the native host.
RUN mkdir -p /usr/local/libexec && \
    mv /spike/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex-code-mode-host /usr/local/libexec/codex-code-mode-host && \
    printf '#!/bin/sh\nexec /usr/bin/env -u NODE_OPTIONS /usr/local/bin/node --disable-sigusr1 --experimental-strip-types /app/src/entrypoint.ts connect-host\n' > /spike/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex-code-mode-host && \
    chmod 0555 /spike/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex-code-mode-host /usr/local/libexec/codex-code-mode-host
COPY src ./src
RUN ln -s /app/src/web/opencrane-web.py /usr/local/bin/opencrane-web && \
    find /app/src /app/libs /scripts/private-memory-qualification /apps/computer/src \
      -type d -exec chmod 0555 {} + && \
    find /app/src /app/libs /scripts/private-memory-qualification /apps/computer/src \
      -type f -exec chmod 0444 {} + && \
    chmod 0444 /app/package.json /app/package-lock.json /app/LICENSE && \
    chmod 0555 /usr/local/bin/tool-user /app/src/web/opencrane-web.py
ENV PATH="/opt/python/bin:/usr/local/bin:/usr/bin:/bin"
CMD ["/usr/bin/prlimit", "--core=0:0", "--", "/usr/bin/env", "-u", "NODE_OPTIONS", "/usr/local/bin/node", "--disable-sigusr1", "--experimental-strip-types", "/app/src/entrypoint.ts"]
