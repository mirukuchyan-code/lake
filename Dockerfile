FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends zip && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
RUN zip -qr source.zip games web package*.json *.mjs Dockerfile LICENSE README.md render.yaml
ENV NODE_ENV=production
CMD ["node","main.mjs"]
