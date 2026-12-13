const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const { getDatabasePath } = require("../src/database-path");

test("usa o Volume Railway como armazenamento padrão do SQLite", () => {
  const volumePath = path.join(os.tmpdir(), "ninex-railway-volume");
  assert.equal(
    getDatabasePath({ RAILWAY_VOLUME_MOUNT_PATH: volumePath, RAILWAY_PROJECT_ID: "project" }),
    path.join(volumePath, "moderation.sqlite"),
  );
});

test("falha no Railway quando não há caminho de banco configurado", () => {
  assert.throws(
    () => getDatabasePath({ RAILWAY_PROJECT_ID: "project" }),
    /Volume persistente/,
  );
});

test("aceita caminho absoluto no volume quando o Railway não fornece o mount path", () => {
  const databasePath = "/data/moderation.sqlite";
  assert.equal(
    getDatabasePath({ RAILWAY_PROJECT_ID: "project", DATABASE_PATH: databasePath }),
    path.resolve(databasePath),
  );
});

test("impede configurar o banco fora do Volume Railway", () => {
  const volumePath = path.join(os.tmpdir(), "ninex-railway-volume");
  assert.throws(
    () => getDatabasePath({
      RAILWAY_VOLUME_MOUNT_PATH: volumePath,
      RAILWAY_PROJECT_ID: "project",
      DATABASE_PATH: path.join(os.tmpdir(), "moderation.sqlite"),
    }),
    /dentro do Volume persistente/,
  );
});
