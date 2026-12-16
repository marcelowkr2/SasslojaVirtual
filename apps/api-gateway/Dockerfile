FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY apps/api-gateway/package.json apps/api-gateway/package.json
RUN npm install
COPY apps/api-gateway apps/api-gateway
RUN npm run build -w apps/api-gateway

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/apps/api-gateway/dist /app/dist
COPY --from=build /app/apps/api-gateway/package.json /app/package.json
EXPOSE 3000
CMD ["node", "dist/main.js"]
