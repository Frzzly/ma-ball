# ---- build client ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY shared shared
COPY client client
RUN npm run build

# ---- runtime: server only ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=1234 HOST=0.0.0.0
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --workspace=@maball/server --workspace=@maball/shared && npm cache clean --force
COPY shared/src shared/src
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 1234
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:1234/healthz || exit 1
CMD ["node", "--import", "tsx", "server/src/index.ts"]
