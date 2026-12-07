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
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 INTRA_DB=/data/intra.sqlite INTRA_MEDIA_DIR=/media BODY_SIZE_LIMIT=200M
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils ffmpeg python3-minimal tesseract-ocr tesseract-ocr-rus tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
COPY --from=build /runtime/ ./
RUN install -d -o node -g node -m 0700 /data /media
USER node
VOLUME ["/data", "/media"]
EXPOSE 3000
CMD ["node", "build"]
