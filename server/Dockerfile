# Embervale multiplayer server. Build context = the repository root (fly.toml at the root points here), so the
# Fly.io GitHub launcher and `fly deploy` from the repo root both work. Copies only server/ and the game's pure
# rules modules (js/items.js, js/data*.js, js/combat.js) that live PvP shares with the game.
FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/src ./src
COPY server/data ./data
COPY js/items.js js/combat.js js/data.js js/data60.js js/data_c6.js js/data_c7.js js/data_enc.js js/data_promo2.js js/colo_data.js /app/js/
USER node
EXPOSE 8080
ENV PORT=8080
CMD ["node", "src/index.js"]
