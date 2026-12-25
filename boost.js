const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const Database = require("better-sqlite3-multiple-ciphers");

dotenv.config({ quiet: true });

// Path to the encrypted SQLite database created by the bot (same default as src/db.ts)
const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), "userData", "pyromodxp.sqlite");
const rawKey = process.env.DB_ENCRYPTION_KEY;

if (!rawKey || !/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    console.error("❌ DB_ENCRYPTION_KEY is missing or invalid (expected 64 hex characters).");
    process.exit(1);
}
if (!fs.existsSync(DB_PATH)) {
    console.error(`❌ Database not found at ${DB_PATH}. Start the bot once (or run "npm run migrate") first.`);
    process.exit(1);
}

const db = new Database(DB_PATH);
db.pragma(`key = "x'${rawKey.toLowerCase()}'"`);

try {
    // NEW LOGIC: Only add levels if their level is strictly greater than 5
    const update = db.prepare("UPDATE users SET level = level + 3 WHERE level > 5");
    const updateAll = db.transaction(() => update.run());

    const before = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const skipped = db.prepare("SELECT COUNT(*) AS count FROM users WHERE level <= 5").get().count;
    const info = updateAll();
    const processed = info.changes;

    console.log(`✅ Updated ${processed} users (+3 levels).`);
    console.log(`⏩ Skipped ${skipped} users at level 5 or below.`);
    console.log(`\n🎉 Finished processing! Reverted ${processed} users out of ${before}. Skipped ${skipped} low-level users.`);
} catch (err) {
    console.error("❌ Failed to update levels:", err.message);
    process.exitCode = 1;
} finally {
    db.close();
}
