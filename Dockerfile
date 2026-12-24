FROM node:22-alpine AS base
# Prisma's engines need OpenSSL, which the Alpine image does not include.
RUN apk add --no-cache openssl
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
# `npm ci` runs `prisma generate`, which needs the schema.
COPY prisma ./prisma
RUN npm ci

FROM base AS builder
# Next.js writes NEXT_PUBLIC_* values into the build, so they are needed here too.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
# prisma/seed.ts imports from here.
COPY --from=builder /app/src ./src
RUN mkdir -p /app/db
EXPOSE 3000
CMD ["npm", "run", "start"]
