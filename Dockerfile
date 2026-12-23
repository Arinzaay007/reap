FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV REAP_EXECUTION_MODE=simulated

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY README.md ./

RUN mkdir -p data && chown -R node:node /app
USER node

EXPOSE 8080
CMD ["npm", "start"]
