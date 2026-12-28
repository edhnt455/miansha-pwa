FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY shared ./shared
COPY public ./public
RUN npm run build

FROM nginx:1.28-alpine
LABEL org.opencontainers.image.title="miansha-pwa"
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/entrypoint.sh /entrypoint.sh
COPY --from=build /app/dist /usr/share/nginx/html
ENV API_UPSTREAM=http://127.0.0.1:45321
ENV PWA_LISTEN=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD /bin/sh -c 'wget -q -O /dev/null "http://127.0.0.1:$${PWA_LISTEN##*:}/healthz"'
ENTRYPOINT ["/entrypoint.sh"]
