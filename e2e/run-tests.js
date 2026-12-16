const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

async function run() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ninex-playwright-"));
  let exitCode = 1;
  try {
    const cli = require.resolve("@playwright/test/cli");
    const result = spawnSync(process.execPath, [
      cli,
      "test",
      "--config=e2e/playwright.config.js",
    ], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, NINEX_E2E_DATA_DIRECTORY: directory },
      stdio: "inherit",
    });
    exitCode = result.status ?? 1;
    if (result.error) throw result.error;
  } finally {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  process.exitCode = exitCode;
}

run().catch((error) => {
  console.error("Falha na execução dos testes E2E:", error);
  process.exitCode = 1;
});
