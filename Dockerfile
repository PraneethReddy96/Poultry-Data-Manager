# Stage 1: Build the Vite React frontend
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

# Set VITE_SHOW_DEMO_LOGINS=true as a Railway build variable if you want quick-fill demo logins on the login screen
ARG VITE_SHOW_DEMO_LOGINS=false
ENV VITE_SHOW_DEMO_LOGINS=$VITE_SHOW_DEMO_LOGINS

RUN npm run build

# Stage 2: Production runtime (Express + SQLite + built frontend)
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV COOKIE_SECURE=true
ENV DATA_DIR=/app/data
ENV PORT=3001

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY --from=builder /app/dist ./dist

# Ensure persistent data directory exists (mount a Railway Volume at /app/data)
RUN mkdir -p /app/data/uploads

EXPOSE 3001

CMD ["node", "server/index.js"]
