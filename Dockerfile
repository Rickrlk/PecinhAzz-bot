FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache ffmpeg python3 make g++

COPY . .

RUN echo "ARQUIVOS RECEBIDOS:" && ls -la /app
RUN test -f /app/index.js

RUN npm install --omit=dev

CMD ["node", "/app/index.js"]
