FROM node:24-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY *.test.js ./
RUN npm test

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/src ./src
COPY northflank-start.sh ./
ENV NODE_ENV=production PORT=4000 SQLITE_DB_PATH=/data/tnb/voice-ledger.sqlite TREASURY_DB_PATH=/data/tnb/treasury.sqlite
EXPOSE 4000
CMD ["sh", "./northflank-start.sh"]
