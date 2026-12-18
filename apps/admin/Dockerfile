FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=http://localhost:3000
ARG NEXT_PUBLIC_STORE_BASE_DOMAIN=localhost
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_STORE_BASE_DOMAIN=$NEXT_PUBLIC_STORE_BASE_DOMAIN
WORKDIR /app/apps/admin
COPY apps/admin/package.json ./package.json
RUN npm install
COPY apps/admin ./
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app/apps/admin
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/apps/admin/.next/standalone ./
COPY --from=build /app/apps/admin/.next/static ./.next/static
EXPOSE 3000
CMD ["node", "server.js"]
