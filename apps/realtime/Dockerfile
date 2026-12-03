# The rooms server (ADR 0018), as a container for any host that runs Docker images.
# Build from the repository root:
#   docker build -f apps/realtime/Dockerfile -t afterglow-realtime .
# Run with a persistent disk mounted at /data, where the rooms are saved:
#   docker run -p 8080:8080 -v afterglow-rooms:/data afterglow-realtime

FROM node:22.20.0-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
# Only the server's runtime dependencies, with no workspace packages: it needs none at runtime.
RUN pnpm deploy --filter @afterglow/realtime --prod --legacy /out

FROM node:22.20.0-slim
ENV NODE_ENV=production \
    PORT=8080 \
    DATABASE_PATH=/data/rooms.sqlite
WORKDIR /app
COPY --from=build /out .
# Node runs the TypeScript sources directly (type stripping), so there is no build step.
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# Runs as root so it can write to a host's mounted volume, which is usually root-owned.
CMD ["node", "src/main.ts"]
