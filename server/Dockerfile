FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY .sequelizerc ./
RUN mkdir -p uploads && chown -R node:node /app
USER node
EXPOSE 4000
# Apply migrations and core reference data, then start. Demo data only when ALLOW_DEMO_SEED=true.
CMD ["sh", "-c", "node src/db/cli.js migrate && node src/db/cli.js seed && if [ \"$ALLOW_DEMO_SEED\" = \"true\" ]; then node src/db/cli.js seed-demo; fi && node src/server.js"]
