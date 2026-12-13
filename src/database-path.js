const path = require("node:path");

function getDatabasePath(environment = process.env) {
  const volumePath = environment.RAILWAY_VOLUME_MOUNT_PATH;
  const isRailway = Boolean(
    environment.RAILWAY_ENVIRONMENT_ID
    || environment.RAILWAY_PROJECT_ID
    || environment.RAILWAY_SERVICE_ID,
  );
  if (isRailway && !volumePath && !environment.DATABASE_PATH) {
    throw new Error("Anexe um Volume persistente e configure DATABASE_PATH no serviço Railway.");
  }
  if (isRailway && !volumePath && !path.isAbsolute(environment.DATABASE_PATH)) {
    throw new Error("DATABASE_PATH precisa ser absoluto e apontar para o Volume Railway.");
  }

  const volumeRoot = volumePath ? path.resolve(volumePath) : null;
  const defaultPath = volumeRoot
    ? path.join(volumeRoot, "moderation.sqlite")
    : "./data/moderation.sqlite";
  const databasePath = path.resolve(environment.DATABASE_PATH || defaultPath);

  if (volumeRoot) {
    const relativePath = path.relative(volumeRoot, databasePath);
    if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${path.sep}`)
      || path.isAbsolute(relativePath)) {
      throw new Error("DATABASE_PATH precisa apontar para um arquivo dentro do Volume persistente da Railway.");
    }
  }

  return databasePath;
}

module.exports = { getDatabasePath };
