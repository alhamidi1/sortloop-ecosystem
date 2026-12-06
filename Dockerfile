# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY web/package.json web/package-lock.json* ./
RUN npm ci

COPY web/ ./
RUN node scripts/copy-ort.mjs && npm run build

FROM nginx:1.27-alpine AS runtime
RUN rm -rf /usr/share/nginx/html/*
COPY --from=builder /app/dist /usr/share/nginx/html/sortloop-ecosystem

# Serve both /sortloop-ecosystem/ (Vite base) and root / redirect
RUN printf 'server {\n\
  listen 8080;\n\
  server_name _;\n\
  include /etc/nginx/mime.types;\n\
  types { application/wasm wasm; }\n\
  location = / { return 302 /sortloop-ecosystem/; }\n\
  location /sortloop-ecosystem/ {\n\
    alias /usr/share/nginx/html/sortloop-ecosystem/;\n\
    try_files $uri $uri/ /sortloop-ecosystem/index.html;\n\
  }\n\
}\n' > /etc/nginx/conf.d/default.conf

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
