FROM node:22-alpine
WORKDIR /app
COPY server.cjs ./server.cjs
RUN node --check server.cjs
USER node
CMD ["node", "server.cjs"]
