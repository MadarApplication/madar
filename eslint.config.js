import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Classes that ignore the text direction, such as `ml-4` or `left-0`, mirror wrongly in Arabic.
const PHYSICAL_CLASS =
  /(^|[\s:!-])(m[lr]|p[lr]|left|right|border-[lr]|rounded-(l|r|tl|tr|bl|br)|scroll-[mp][lr])-|text-(left|right)\b/;
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(rgb|hsl|oklch)a?\(|-\[(#|rgb|hsl|oklch)/;

const design = {
  rules: {
    classes: {
      meta: { type: 'problem', schema: [] },
      create(context) {
        const check = (node, text) => {
          if (PHYSICAL_CLASS.test(text)) {
            context.report({
              node,
              message: 'Use logical classes (ms-, pe-, start-, text-start) for RTL.',
            });
          }
          if (RAW_COLOUR.test(text)) {
            context.report({ node, message: 'Use a design token instead of a raw colour.' });
          }
        };
        const visit = (node) => {
          if (!node) return;
          if (node.type === 'Literal' && typeof node.value === 'string') check(node, node.value);
          else if (node.type === 'TemplateElement') check(node, node.value.raw);
          else {
            for (const key of context.sourceCode.visitorKeys[node.type] ?? []) {
              const child = node[key];
              if (Array.isArray(child)) child.forEach(visit);
              else visit(child);
            }
          }
        };
        return {
          'JSXAttribute[name.name=/^(className|shape)$/]': (node) => visit(node.value),
          'CallExpression[callee.name=/^(cn|cva)$/]': (node) => node.arguments.forEach(visit),
        };
      },
    },
  },
};

export default tseslint.config(
  { ignores: ['**/dist/', '**/.next/', '**/.wrangler/', '**/node_modules/', '**/next-env.d.ts'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: { allowDefaultProject: ['*.js', 'apps/web/*.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-console': 'error',
      eqeqeq: 'error',
    },
  },
  {
    files: ['apps/web/**/*.tsx', 'packages/ui/**/*.tsx'],
    ...jsxA11y.flatConfigs.strict,
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
    plugins: { design, 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules, 'design/classes': 'error' },
  },
  {
    // The Worker's entry point owns the only connection to the console.
    files: ['apps/api/src/index.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/test/**', '**/tests/**', '**/e2e/**'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
  { files: ['**/*.{js,mjs}'], extends: [tseslint.configs.disableTypeChecked] },
);
