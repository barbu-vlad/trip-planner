# --- Build stage ---
FROM node:20-alpine AS builder
WORKDIR /app
# No default on purpose — the public API URL must be supplied at build time
# (docker-compose passes it from the deployment environment).
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Absolute share-target URL (e.g. https://trip.isabar.org/share-target);
# empty = keep the manifest's relative action (local dev). Patcher:
# scripts/set-share-target.mjs — Android only registers PWA share
# destinations reliably with an absolute action URL.
ARG SHARE_TARGET_URL
ENV SHARE_TARGET_URL=$SHARE_TARGET_URL
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build && node scripts/set-share-target.mjs

# --- Run stage ---
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]