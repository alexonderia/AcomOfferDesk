FROM node:26-alpine AS build
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
COPY web/scripts/copy-pdf-assets.mjs ./scripts/copy-pdf-assets.mjs
RUN npm ci
COPY web/ .
COPY shared/fonts /app/shared/fonts
RUN npm run build

FROM nginx:1.30.8-alpine
RUN apk upgrade --no-cache
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
