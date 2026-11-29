import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'reference/**', 'assets/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // packages/shared is the deterministic simulation (see CLAUDE.md conventions).
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG (createRng) so the simulation stays deterministic.' },
        { object: 'Date', property: 'now', message: 'Use the tick, not wall-clock time.' },
        { object: 'performance', property: 'now', message: 'Use the tick, not wall-clock time.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportDefaultDeclaration', message: 'No default exports in shared.' },
        { selector: "NewExpression[callee.name='Date']", message: 'Use the tick, not wall-clock time.' },
      ],
    },
  },
);
