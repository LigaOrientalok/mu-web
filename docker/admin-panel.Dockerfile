FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY shared/package.json shared/
COPY admin-panel/package.json admin-panel/
RUN npm install --workspaces --include-workspace-root
COPY shared shared
COPY admin-panel admin-panel
ARG VITE_API_URL=http://localhost:3001
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build -w shared && npm run build -w admin-panel

FROM nginx:alpine
COPY --from=build /app/admin-panel/dist /usr/share/nginx/html
COPY docker/nginx-spa.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
