FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.js storage.js import.js ./
COPY public/ public/
USER node
EXPOSE 3080
CMD ["node", "server.js"]
