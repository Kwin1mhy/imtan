FROM node:24-slim
WORKDIR /app
COPY package.json ./
COPY public ./public
COPY server ./server
RUN mkdir data && chown node data
USER node
ENV HOST=0.0.0.0
VOLUME /app/data
CMD ["node", "server/index.js"]
