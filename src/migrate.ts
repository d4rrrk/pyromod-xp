// Let this script control when the migration runs so its output is accurate.
process.env.PYROMOD_SKIP_AUTO_MIGRATE = "1";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DB_PATH, migrateFromLegacyJson, getStats, closeDatabase } = require("./db");

const force = process.argv.includes("--force");

const result = migrateFromLegacyJson({ force });
const stats = getStats();

console.log(`Database: ${DB_PATH}`);
if (result.alreadyMigrated) {
  console.log("Legacy JSON migration had already been completed previously (use --force to re-scan for missing rows).");
} else {
  console.log(
    `Imported ${result.usersImported} users (${result.usersSkipped} already present) and ` +
      `${result.exclusionsImported} exclusions (${result.exclusionsSkipped} already present).`
  );
}
console.log(`Database now contains ${stats.users} users and ${stats.exclusions} exclusions.`);
closeDatabase();
