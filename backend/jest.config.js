/** @type {import('ts-jest').JestConfigWithTsJest} */
export default {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  extensionsToTreatAsEsm: [".ts"],
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1",
    // sanitize-html 2.18 uses htmlparser2 12 (ESM only); Jest on Node < 24.9 cannot require ESM,
    // so tests use the dual-format 10.x build (devDependency alias). The app itself loads 12.
    "^htmlparser2$": "htmlparser2-cjs",
  },
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { useESM: true, diagnostics: { ignoreCodes: [151002] } }],
  },
  roots: ["<rootDir>/jest"],
  setupFiles: ["<rootDir>/jest/setup/env.ts"],
  testMatch: ["**/*.test.ts"],
  testPathIgnorePatterns: ["/node_modules/", "/dist/"],
  testTimeout: 60000,
};
