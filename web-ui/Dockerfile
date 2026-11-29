# Ghost Forge web UI for a self-hosted server (see deploy/server/README.md).
# Runs `next start`: the terminal (PTY) bridge and Mac bridge are not included.
FROM node:26-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_PUBLIC_GF_SERVER_MODE=1
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 HOME=/home/node
RUN mkdir -p /home/node/.ghostforge && chown -R node:node /home/node /app/.next
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx","next","start","-p","3000","-H","0.0.0.0"]
