FROM node:22-alpine
WORKDIR /app
COPY server.cjs membership-media.cjs ./
RUN node --check server.cjs && node --check membership-media.cjs
USER node
CMD ["node", "server.cjs"]
