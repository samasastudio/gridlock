FROM node:24-slim AS builder

WORKDIR /app

COPY tsconfig.base.json ./tsconfig.base.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/core/tsconfig.json ./packages/core/tsconfig.json

RUN cd /app/packages/core \
  && npm install --no-audit --no-fund \
  && npm install --no-save --no-audit --no-fund typescript@~5.7.2

COPY packages/core/src ./packages/core/src

RUN /app/packages/core/node_modules/.bin/tsc -p /app/packages/core/tsconfig.json

FROM node:24-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY packages/core/package.json ./packages/core/package.json

RUN cd /app/packages/core \
  && npm install --omit=dev --no-audit --no-fund \
  && npm cache clean --force

COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY scripts/cloud-run-bootstrap.mjs ./scripts/cloud-run-bootstrap.mjs
COPY scripts/start-cloud-run-service.mjs ./scripts/start-cloud-run-service.mjs
COPY scripts/run-cloud-run-job.mjs ./scripts/run-cloud-run-job.mjs

RUN chmod -R a+rX /app

USER node

EXPOSE 8080

CMD ["node", "scripts/start-cloud-run-service.mjs"]
