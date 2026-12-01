import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Simulation objects keep one shape for the engine (packages/shared/src/shape.ts): clear a field, don't delete it. */
const DELETE_MESSAGE = "Use unset() from shape.ts: `delete` changes the object's hidden class and slows every hot loop that reads it.";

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
        { selector: "UnaryExpression[operator='delete']", message: DELETE_MESSAGE },
      ],
    },
  },
  {
    files: ['packages/server/src/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', { selector: "UnaryExpression[operator='delete']", message: DELETE_MESSAGE }] },
  },
  {
    // Tests build odd shapes on purpose (a snapshot missing a field).
    files: ['packages/*/src/**/*.test.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
