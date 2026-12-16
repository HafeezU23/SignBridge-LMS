/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "modules-never-import-modules",
      comment: "Modules receive each other as injected APIs. They never import one another.",
      severity: "error",
      from: { path: "^src/modules/([^/]+)/" },
      to: { path: "^src/modules/([^/]+)/", pathNot: "^src/modules/$1/" },
    },
    {
      name: "only-app-imports-module-entry",
      comment: "Only the composition root (src/app.ts), server.ts and tests may import a module index.ts.",
      severity: "error",
      from: { pathNot: ["^src/app[.]ts$", "^server[.]ts$", "^jest/"] },
      to: { path: "^src/modules/[^/]+/index[.](ts|js)$" },
    },
    {
      name: "shared-never-imports-modules",
      comment: "Shared kernel must never import anything from modules.",
      severity: "error",
      from: { path: "^src/shared/" },
      to: { path: "^src/modules/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
