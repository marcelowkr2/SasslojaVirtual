FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY services/tenant/package.json services/tenant/package.json
RUN npm install
COPY services/tenant services/tenant
RUN npm run build -w services/tenant

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/services/tenant/dist /app/dist
COPY --from=build /app/services/tenant/package.json /app/package.json
EXPOSE 3002
CMD ["node","dist/main.js"]
