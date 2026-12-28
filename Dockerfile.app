# Stage 1: Builder
FROM node:24-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm ci --omit=dev

# Stage 2: Runtime (sadece gerekli dosyalar)
FROM node:24-alpine
WORKDIR /app
COPY --from=builder /app/build ./build
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
# PostgreSQL geçişleri: her açılışta uygulanır, başarısızsa uygulama başlamaz
COPY --from=builder /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=builder /app/drizzle ./drizzle
EXPOSE 5756
ENV NODE_ENV=production
# root yerine imajdaki kısıtlı kullanıcı (dosyalar root'a ait, yalnızca okunur; uygulama diske yazmaz)
USER node
# exec: kapatma sinyali (SIGTERM) node'a ulaşsın
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node build/index.js"]
