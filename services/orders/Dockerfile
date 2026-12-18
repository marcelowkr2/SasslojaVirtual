FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY services/orders/package.json services/orders/package.json
RUN npm install
COPY services/orders services/orders
RUN npm run build -w services/orders

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/services/orders/dist /app/dist
COPY --from=build /app/services/orders/package.json /app/package.json
EXPOSE 3005
CMD ["node","dist/main.js"]
