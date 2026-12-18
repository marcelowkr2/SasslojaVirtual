FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY services/catalog/package.json services/catalog/package.json
RUN npm install
COPY services/catalog services/catalog
RUN npm run build -w services/catalog

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/services/catalog/dist /app/dist
COPY --from=build /app/services/catalog/package.json /app/package.json
EXPOSE 3004
CMD ["node","dist/main.js"]
