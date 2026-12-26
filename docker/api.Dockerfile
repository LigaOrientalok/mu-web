FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY shared/package.json shared/
COPY game-data/package.json game-data/
COPY database/package.json database/
COPY api/package.json api/
RUN npm install --workspaces --include-workspace-root
COPY shared shared
COPY game-data game-data
COPY database database
COPY api api
RUN npm run build -w shared && npm run build -w game-data && npm run build -w database && npm run build -w api

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
EXPOSE 3001
CMD ["node", "api/dist/index.js"]
