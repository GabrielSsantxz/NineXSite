const path = require("node:path");
const { defineConfig } = require("@playwright/test");

const port = 3138;
const baseURL = `http://127.0.0.1:${port}`;
const dataDirectory = process.env.NINEX_E2E_DATA_DIRECTORY;
if (!dataDirectory || !path.basename(dataDirectory).startsWith("ninex-playwright-")) {
  throw new Error("O diretório temporário E2E não foi configurado.");
}

module.exports = defineConfig({
  testDir: ".",
  testMatch: "**/*.flow.js",
  fullyParallel: false,
  reporter: "list",
  outputDir: path.join(dataDirectory, "test-results"),
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
  },
  webServer: {
    command: "node e2e/start-test-server.js",
    cwd: path.resolve(__dirname, ".."),
    url: `${baseURL}/api/status`,
    timeout: 60_000,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      PUBLIC_URL: baseURL,
      DATABASE_PATH: path.join(dataDirectory, "ninex.sqlite"),
      DISCORD_GUILD_ID: "12345678901234567",
      DISCORD_CLIENT_ID: "",
      DISCORD_CLIENT_SECRET: "",
      DISCORD_BOT_TOKEN: "",
      DISCORD_REDIRECT_URI: `${baseURL}/auth/discord/callback`,
      BOT_API_KEY: "",
      SESSION_SECRET: "playwright-test-session-secret-0123456789",
      SITE_OWNER_ROLE_ID: "",
      STAFF_ROLE_PERMISSIONS: "",
    },
  },
});
