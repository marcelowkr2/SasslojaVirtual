FROM node:22-alpine AS build
WORKDIR /app/apps/storefront
ARG NEXT_PUBLIC_API_URL=http://localhost:3000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY apps/storefront/package.json ./package.json
RUN npm install
COPY apps/storefront ./
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app/apps/storefront
ENV NODE_ENV=production
ENV PORT=3005
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/apps/storefront/.next/standalone ./
COPY --from=build /app/apps/storefront/.next/static ./.next/static
COPY --from=build /app/apps/storefront/public ./public
EXPOSE 3005
CMD ["node","server.js"]
