import js from '@eslint/js';
import ts from 'typescript-eslint';
export default ts.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/generated/**',
      '**/.turbo/**',
      '**/next-env.d.ts',
      'playwright-report/**',
      'test-results/**',
      '.local/**',
      // Native shells: generated platform projects and build output (docs/APPS.md).
      'apps/mobile/android/**',
      'apps/mobile/ios/**',
      'apps/mobile/www/**',
      'apps/desktop/src-tauri/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/{web,staff,support}/src/**/*.{ts,tsx}', 'packages/{portal,ui}/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@taleshelf/database',
                '@taleshelf/database/**',
                '@taleshelf/metadata',
                '@taleshelf/metadata/**',
                '@prisma/**',
                'openid-client',
                '**/apps/api/**',
                '**/packages/database/**',
              ],
              message:
                'Browser-Anwendungen greifen über /api und die gemeinsamen Verträge auf Fachdaten zu.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{mjs,js}'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    // Keycloak login theme scripts run in the browser.
    files: ['apps/identity/themes/**/*.js'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        DOMException: 'readonly',
      },
    },
  },
);
