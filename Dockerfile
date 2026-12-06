FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev && \
    mkdir /runtime && cp -R build node_modules package.json migrations scripts /runtime/ && \
    chmod -R a+rX /runtime

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 INTRA_DB=/data/intra.sqlite
COPY --from=build /runtime/ ./
RUN install -d -o node -g node -m 0700 /data
USER node
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "build"]
