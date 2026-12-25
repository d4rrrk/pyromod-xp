FROM node:18-bullseye

WORKDIR /app

# Install dependencies (including devDependencies needed for the TypeScript build)
COPY package*.json ./
RUN npm ci

# Copy source code and config
COPY . .

# Build the TypeScript code (creates /app/build)
RUN npm run build

# Start the compiled bot
CMD ["node", "build/index.js"]
