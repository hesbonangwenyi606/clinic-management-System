import { defineConfig } from 'prisma/config';

// Prisma 6 resolves the schema's env() reference during offline validation.
process.env.DATABASE_URL = 'postgresql://schema:placeholder@127.0.0.1:1/schema';

export default defineConfig({ schema: 'prisma/schema.prisma' });
