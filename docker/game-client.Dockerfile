FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY shared/package.json shared/
COPY game-data/package.json game-data/
COPY game-client/package.json game-client/
RUN npm install --workspaces --include-workspace-root
COPY shared shared
COPY game-data game-data
COPY game-client game-client
ARG VITE_API_URL=http://localhost:3001
ARG VITE_GAME_URL=ws://localhost:2567
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_GAME_URL=$VITE_GAME_URL
RUN npm run build -w shared && npm run build -w game-data && npm run build -w game-client

FROM nginx:alpine
COPY --from=build /app/game-client/dist /usr/share/nginx/html
COPY docker/nginx-spa.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
