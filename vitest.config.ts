import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Run tests against the shared TypeScript sources so they don't depend on
      // a prior `npm run build:shared` (shared/dist is a build output and is
      // not committed).
      "@biosync/shared": fileURLToPath(new URL("./shared/src/index.ts", import.meta.url)),
    },
  },
  test: {
    // sqlite3 is a native addon. In the default "threads" pool it runs inside a
    // worker_thread, and on Node 22 its pending callbacks fire during worker
    // teardown and abort the whole process (napi_throw FATAL ERROR) after the
    // tests finish. Child processes ("forks") tear down cleanly.
    pool: "forks",
  },
});
