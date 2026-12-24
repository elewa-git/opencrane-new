FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS runner-protection
WORKDIR /app/scripts/private-memory-qualification
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev
COPY scripts/private-memory-qualification .
COPY libs/isolation/main/package.json /app/libs/isolation/main/package.json
COPY libs/isolation/main/src/protection /app/libs/isolation/main/src/protection
RUN mkdir -p /app/node_modules/@opencrane && \
    ln -s ../../libs/isolation/main /app/node_modules/@opencrane/isolation
RUN nice -n 10 gcc -shared -fPIC -Wall -Wextra -Werror -I/usr/local/include/node \
       -o /app/libs/isolation/main/src/protection/runner-protection.node \
       /app/libs/isolation/main/src/protection/runner-protection.c && \
    ln -s /app/libs/isolation/main/src/protection/runner-protection.node runner-protection.node

# Exercise the app listeners with the native helper in the isolated qualification tests.
COPY apps/server/src/service-protection.ts /app/apps/server/src/service-protection.ts
COPY apps/computer/src/supervisor/service-protection.ts /app/apps/computer/src/supervisor/service-protection.ts

FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS native-codex
WORKDIR /native
COPY spikes/s0-1b-proxy-gvisor/package.json spikes/s0-1b-proxy-gvisor/package-lock.json ./
RUN nice -n 10 npm ci --omit=dev --ignore-scripts && \
    cd node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin && \
    echo '1748767b230ebfc3d4ab7e4e254920d0c0ad9691fd8c11f190e7d44511a4a92e  codex' \
      | sha256sum -c - && \
    cd /native/node_modules/@openai/codex/bin && \
    echo '61b0194f3bb6534439c8d26a3ed57d0805f84b884588b761795323eeb92fcf70  codex.js' \
      | sha256sum -c - && \
    test "$(node codex.js --version)" = 'codex-cli 0.159.2'

FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS build
WORKDIR /app
COPY . .
RUN nice -n 10 npm ci && nice -n 10 npm run build -w apps/web && nice -n 10 npm prune --omit=dev

FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS runtime
WORKDIR /app
# Keep the gateway's HTTPS roots in the image, from the authenticated Debian main snapshot.
RUN printf '%s\n' \
      'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20260713T000000Z bookworm main' \
      > /tmp/https-main.list && \
    apt-get -o Dir::Etc::sourcelist=/tmp/https-main.list -o Dir::Etc::sourceparts=- update && \
    apt-get -o Dir::Etc::sourcelist=/tmp/https-main.list -o Dir::Etc::sourceparts=- \
      install -y --no-install-recommends ca-certificates=20230311+deb12u1 \
      openssl=3.0.20-1~deb12u2 libssl3=3.0.20-1~deb12u2 && \
    rm -rf /var/lib/apt/lists/* /tmp/https-main.list
COPY --from=build /app /app
COPY --from=runner-protection /app/libs/isolation/main/src/protection/runner-protection.node \
  /app/libs/isolation/main/src/protection/runner-protection.node
# Keep the probes and the running service on the same native module.
RUN ln -s /app/libs/isolation/main/src/protection/runner-protection.node \
    /app/scripts/private-memory-qualification/runner-protection.node
# Leave build tools and unrelated packages out of the running image.
RUN rm -rf /app/apps/computer /app/node_modules/@opencrane/computer \
      /app/node_modules/secure-json-parse/benchmarks /app/node_modules/pino/test \
      /app/libs/tools/catalogue/node_modules/fast-uri/test \
      /app/libs/tools/catalogue/node_modules/json-schema-traverse/spec \
      /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=native-codex /native/node_modules/@openai/codex/bin/codex.js \
  /opt/native/node_modules/@openai/codex/bin/codex.js
COPY --from=native-codex /native/node_modules/@openai/codex/package.json \
  /opt/native/node_modules/@openai/codex/package.json
COPY --from=native-codex /native/node_modules/@openai/codex-linux-x64/package.json \
  /opt/native/node_modules/@openai/codex-linux-x64/package.json
COPY --from=native-codex /native/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex \
  /opt/native/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex
COPY --from=build /app/apps/computer/src/codex/private-codex.ts /app/apps/computer/src/codex/private-codex.ts
COPY --from=build /app/apps/computer/src/codex/codex-config.ts /app/apps/computer/src/codex/codex-config.ts
COPY --from=build /app/apps/computer/src/codex/codex-connection.ts /app/apps/computer/src/codex/codex-connection.ts
COPY --from=build /app/apps/computer/src/codex/http.ts /app/apps/computer/src/codex/http.ts
COPY --from=build /app/apps/computer/src/codex/assistant-brief.ts /app/apps/computer/src/codex/assistant-brief.ts
COPY --from=build /app/apps/computer/src/prompts/soul.md /app/apps/computer/src/prompts/soul.md
COPY --from=build /app/apps/computer/src/prompts/persona.md /app/apps/computer/src/prompts/persona.md
COPY --from=build /app/apps/computer/src/prompts/agent-personal.md /app/apps/computer/src/prompts/agent-personal.md
COPY --from=build /app/apps/computer/src/prompts/agent-shared.md /app/apps/computer/src/prompts/agent-shared.md
COPY --from=build /app/apps/computer/src/prompts/agent-routine.md /app/apps/computer/src/prompts/agent-routine.md
COPY --from=build /app/apps/computer/src/prompts/environment-tools.md /app/apps/computer/src/prompts/environment-tools.md
COPY --from=build /app/apps/computer/src/prompts/environment-private.md /app/apps/computer/src/prompts/environment-private.md
COPY --from=build /app/apps/computer/src/prompts/LICENSE-Codex /app/apps/computer/src/prompts/LICENSE-Codex
COPY --from=build /app/apps/computer/src/prompts/NOTICE-Codex /app/apps/computer/src/prompts/NOTICE-Codex
RUN ln -s /opt/native/node_modules/@openai/codex/bin/codex.js /usr/local/bin/codex
ADD --checksum=sha256:65691ff77eb6fa44c908b77a1082c9f092c3b9733b5cefabec0d1104890e21a8 \
  https://dl.k8s.io/release/v1.37.1/bin/linux/amd64/kubectl /usr/local/bin/kubectl
ADD --checksum=sha256:daca5cda76e8c5ab0c1a75912fecf2d6365095403f810db72029c49d14a37e7b \
  https://github.com/agentgateway/agentgateway/releases/download/v1.5.0/agentgateway-linux-amd64 \
  /usr/local/bin/agentgateway
RUN chmod 755 /usr/local/bin/kubectl /usr/local/bin/agentgateway

# Copy only the cleaned filesystem so deleted files cannot ship in older layers.
FROM scratch
COPY --from=runtime / /
ARG SOURCE_REVISION
LABEL org.opencontainers.image.revision="$SOURCE_REVISION"
ENV NODE_VERSION=22.23.1 YARN_VERSION=1.22.22
WORKDIR /app
USER node
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "--experimental-strip-types", "apps/server/src/main.ts"]
