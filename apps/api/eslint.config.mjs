import tseslint from 'typescript-eslint';

const boundaries = {
  patterns: [
    {
      regex: '(?:^|/)(?:apps/)?web(?:/|$)|^@cms/web(?:/|$)',
      message:
        'The API must communicate across the frontend boundary through its public HTTP contract.',
    },
    {
      regex: '(?:^|/)packages/access(?:/|$)|^@cms/access/',
      message: 'Use the public @cms/access entry point.',
    },
  ],
};

export default [
  { ignores: ['dist/**', 'coverage/**'] },
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-debugger': 'error',
      'no-unreachable': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'all',
          argsIgnorePattern: '^_',
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    files: ['**/*.{ts,js,cjs,mjs}'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-restricted-imports': ['error', boundaries],
      'no-restricted-modules': [
        'error',
        {
          patterns: [
            '**/web',
            '**/web/**',
            '@cms/web',
            '@cms/web/**',
            '**/packages/access/**',
            '@cms/access/**',
          ],
        },
      ],
    },
  },
];
