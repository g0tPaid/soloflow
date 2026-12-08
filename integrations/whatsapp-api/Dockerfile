FROM node:22-alpine
WORKDIR /app
COPY server.cjs membership-media.cjs project-meeting-minutes.cjs ./
RUN node --check server.cjs && node --check membership-media.cjs && node --check project-meeting-minutes.cjs
USER node
CMD ["node", "server.cjs"]
