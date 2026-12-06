FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 INTRA_DB=/data/intra.sqlite
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY scripts ./scripts
RUN chmod -R a+rX /app && \
    install -d -o node -g node -m 0700 /data
USER node
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "build"]
