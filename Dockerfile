# Portable image for any container host (Hugging Face Spaces, Fly.io, Railway, Cloud Run, ...).
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/client/dist ./client/dist
COPY package.json ./
# Run as the unprivileged built-in user (uid 1000, which Hugging Face Spaces also requires).
USER node
EXPOSE 3000
# Without DATABASE_URL the app uses embedded Postgres in /app/.data (ephemeral unless a volume is mounted).
CMD ["node", "dist/server/index.js"]
