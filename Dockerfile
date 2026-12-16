
FROM node:22-alpine

WORKDIR /app

COPY . .

RUN echo "ARQUIVOS RECEBIDOS:" && ls -la /app
RUN test -f /app/index.js

RUN npm install --omit=dev

CMD ["node", "/app/index.js"]
