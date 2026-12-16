FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./
COPY services/identity/package.json services/identity/package.json
RUN npm install
COPY services/identity services/identity
RUN npm run build -w services/identity

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/services/identity/dist /app/dist
COPY --from=build /app/services/identity/package.json /app/package.json
EXPOSE 3001
CMD ["node","dist/main.js"]
