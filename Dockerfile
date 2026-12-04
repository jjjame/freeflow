FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN NPM_CONFIG_LEGACY_PEER_DEPS=true npm ci --omit=dev --ignore-scripts

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
LABEL builder="dockerfile"
COPY --from=builder /app/build ./build
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
USER node
CMD ["npm", "run", "start"]
