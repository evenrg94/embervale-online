# Embervale multiplayer server. Build context = the repository root (fly.toml at the root points here), so the
# Fly.io GitHub launcher and `fly deploy` from the repo root both work. Only server/ is copied into the image.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/src ./src
USER node
EXPOSE 8080
ENV PORT=8080
CMD ["node", "src/index.js"]
