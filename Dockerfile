FROM oven/bun:1.3.14

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN mkdir -p /app/data && chown -R bun:bun /app

ENV PETCARE_DB_PATH=/app/data/petcare.sqlite
ENV PETCARE_API_HOST=0.0.0.0
ENV PETCARE_API_PORT=8787

EXPOSE 8787

USER bun

CMD ["bun", "run", "dev"]
