import next from '@next/eslint-plugin-next';
import { defineConfig, globalIgnores } from 'eslint/config';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const backendImports = [
  '@cms/api',
  '@cms/api/**',
  '**/api/src/**',
  '**/api/prisma/**',
  '**/apps/api',
  '**/apps/api/**',
  '@nestjs/*',
  '@nestjs/**',
  '@prisma/*',
  '@prisma/**',
  'prisma',
  'prisma/**',
  'pg',
  'pg/**',
];

export default defineConfig([
  globalIgnores(['.next/**', 'out/**', 'coverage/**', 'next-env.d.ts']),
  ...tseslint.configs.recommended,
  { plugins: { '@next/next': next } },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    plugins: {
      react,
      'react-hooks': reactHooks,
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react/prop-types': 'off', // Component props are checked by TypeScript.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: backendImports,
              message:
                'Use the HTTP API. NestJS and database access belong to apps/api.',
            },
          ],
        },
      ],
    },
  },
]);
