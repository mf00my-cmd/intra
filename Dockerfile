FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build && npm prune --omit=dev && \
    mkdir /runtime && cp -R build node_modules package.json migrations scripts /runtime/ && \
    chmod -R a+rX /runtime

FROM dependencies AS acceptance
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node . .
RUN mkdir -p /app/test-results /app/.svelte-kit && chown node:node /app /app/test-results /app/.svelte-kit
USER node
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 INTRA_DB=/data/intra.sqlite INTRA_MEDIA_DIR=/media BODY_SIZE_LIMIT=200M
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils ffmpeg python3-minimal tesseract-ocr tesseract-ocr-rus tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
COPY --from=build /runtime/ ./
RUN install -d -o node -g node -m 0700 /data /media
USER node
VOLUME ["/data", "/media"]
EXPOSE 3000
CMD ["node", "build"]
