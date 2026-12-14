FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

ENV NODE_ENV=production
ENV PORT=3000
ENV AUTH_DIR=/data/auth_info_baileys

EXPOSE 3000

CMD ["node", "src/index.js"]
