import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
import reactHooks from "eslint-plugin-react-hooks";

// ESLint 9 flat config. `next lint` was removed in Next 16, so this file
// replaces .eslintrc.json and the `lint` script runs `eslint` directly.
export default [
  // src/prisma/contract.d.ts is emitted by `prisma contract emit`; it is not hand-edited.
  { ignores: [".next/**", "node_modules/**", "dist/**", "download/**", "coverage/**", "src/prisma/contract.d.ts"] },
  ...coreWebVitals,
  ...typescript,
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/exhaustive-deps": "warn",
      // Hydration reads (localStorage, media queries) set state in effects on
      // purpose. Warn, do not block; tracked as follow-up cleanup.
      "react-hooks/set-state-in-effect": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
];
