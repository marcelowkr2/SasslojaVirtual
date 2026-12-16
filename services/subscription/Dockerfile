FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY services/subscription/package.json services/subscription/package.json
RUN npm install
COPY services/subscription services/subscription
RUN npm run build -w services/subscription

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/services/subscription/dist /app/dist
COPY --from=build /app/services/subscription/package.json /app/package.json
EXPOSE 3003
CMD ["node","dist/main.js"]
