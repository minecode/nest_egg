# Development image for the Vite + React frontend (HMR; the source is bind-mounted by
# docker-compose.yml). Not a production image.
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5180
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
