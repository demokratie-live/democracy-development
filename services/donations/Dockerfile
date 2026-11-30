# Built from the repository root: docker build -f services/donations/Dockerfile .
# Node is pinned here on purpose: the shared NODE_VERSION build argument of the pipeline is ignored.
FROM node:24.22.3-alpine AS builder
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY services/donations/package.json services/donations/
RUN pnpm install --frozen-lockfile --filter donations --ignore-scripts

COPY services/donations/ services/donations/
RUN pnpm --filter donations build \
  && pnpm --filter donations deploy --prod --legacy --ignore-scripts /out \
  && cp -r services/donations/build /out/build

FROM node:24.22.3-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder /out/package.json ./package.json
COPY --from=builder /out/node_modules ./node_modules
COPY --from=builder /out/build ./build

# Unprivileged user of the base image; nothing is written outside /tmp.
USER 1000:1000
EXPOSE 3000
CMD ["node", "build/index.js"]
