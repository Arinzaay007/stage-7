# BACKSTAGE — single-image Sprite. Zero runtime dependencies.
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund

COPY server.js ./
COPY src ./src
COPY public ./public

ENV PORT=8080
ENV HOST=0.0.0.0
ENV DATA_DIR=/data

EXPOSE 8080

CMD ["node", "server.js"]
