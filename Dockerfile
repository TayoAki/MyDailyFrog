# The server together with the browser version of the app. The native apps connect to the same address.
#
#   docker build -t my-daily-frog .
#   docker run -p 8787:8787 -v frog:/data --env-file .env -e PUBLIC_URL=https://frog.example.com my-daily-frog

FROM node:24-slim AS build
WORKDIR /app
ENV CI=1 EXPO_NO_TELEMETRY=1
COPY package.json package-lock.json ./
COPY apps/mobile/package.json apps/mobile/
COPY apps/server/package.json apps/server/
COPY packages/core/package.json packages/core/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# Everything is bundled, except this one native module.
RUN mkdir -p /out && cp -r node_modules/@resvg /out/

FROM node:24-slim
# The design's own fonts and the emoji come with the server. These cover the other scripts in exported pages.
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-noto-core fonts-noto-cjk \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY --from=build /out/@resvg node_modules/@resvg
COPY --from=build /app/apps/mobile/dist apps/mobile/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY apps/server/package.json apps/server/start.sh apps/server/
EXPOSE 8787
HEALTHCHECK --start-period=20s CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["sh", "apps/server/start.sh"]
