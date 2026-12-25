# Pyrocord XP Bot

Simple, no-nonsense leveling for Discord. The bot tracks voice channel (VC) time and message activity to award XP, levels, leaderboard ranks, and milestone roles.

## Features

- **Message XP** — earns XP per message with a short per-user cooldown (shorter messages are not stored, only IDs/XP/level).
- **Voice XP** — earns XP while actively in a VC with at least one other member, awarded every 15 minutes.
- **Role bonuses** — members with booster/member/twitch roles earn bonus XP.
- **Slash commands** — level profiles, leaderboards, admin XP/level tools, and staff exclusion management.
- **Milestone roles** — automatically assigns and upgrades roles at levels 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, and 100.
- **Rejoin role restore** — when a member leaves and rejoins, their saved level is checked and their earned milestone role is restored automatically.
- **Encrypted SQLite database** — all XP/level data lives in a single **fully encrypted** SQLite file (`userData/pyromodxp.sqlite`, encrypted at rest with SQLite3MultipleCiphers/ChaCha20). All tables (including Discord user IDs) are encrypted on disk; the key is supplied via the `DB_ENCRYPTION_KEY` environment variable and never stored in the repo. Existing JSON data (`userData/*.json`, `exclusions/*.json`) is migrated automatically on first start; once encrypted, plaintext JSON backups should be encrypted or removed.

## Slash Commands

| Command | Description |
| --- | --- |
| `/level [user]` | Shows your (or another member's) level, XP, and rank. |
| `/leaderboard` | Shows the server leaderboard (excludes staff/mod roles). |
| `/modleaderboard` | Shows the leaderboard for staff/brainlet members included via exclusions. |
| `/givexp <userid> <xp>` | Gives XP to a user (staff channel only). |
| `/setlevel <userid> <level>` | Sets a user's level (staff channel only). |
| `/exclusions` | Adds current staff/brainlet role holders to the mod leaderboard exclusions list (D4rk only). |

Slash command registration lives in `src/deploy-commands.ts` and is run with `npm run deploy-commands` after building.

## Technical Details

- **Language:** TypeScript (Node.js 18+).
- **Data:** Strictly stores Discord User IDs, XP, Level, and Rank, encrypted at rest. No message content is ever logged or saved.
- **Database:** [better-sqlite3-multiple-ciphers](https://github.com/m4heshd/better-sqlite3-multiple-ciphers) (SQLite3MultipleCiphers, default ChaCha20 cipher) with WAL mode and full-database encryption at rest. Tables: `users`, `exclusions`, `meta`.
- **Database location:** `userData/pyromodxp.sqlite` by default (override with the `DB_PATH` environment variable). In Docker this sits on the persistent `/home/d4rk/xp-pyromod/userData` volume mount.
- **Encryption:** the database file, WAL/journal files, and all rows (including Discord user IDs) are encrypted. A plaintext database from before encryption was enabled is encrypted in place automatically on first start. Keep `DB_ENCRYPTION_KEY` safe and backed up: without it the database cannot be decrypted/recovered.
- **Intents:** Requires `GUILD_MESSAGES`, `GUILDS`, `GUILD_VOICE_STATES`, and related non-privileged intents. `GUILD_MEMBERS` is used for rejoin role restore and is a privileged intent: if Discord has not approved it yet, the bot automatically logs in without it and the rejoin restore feature stays inactive until approval (enable **Server Members Intent** in the Discord Developer Portal once approved, then restart the bot).

## Environment Variables

Create a `.env` file in the project root:

```env
GUILD_ID=your_guild_id
CLIENT_ID=your_application_id
BOT_TOKEN=your_bot_token
MOD_BOT_COMMANDS=your_mod_commands_channel_id
BOT_COMMANDS=your_bot_commands_channel_id
DB_ENCRYPTION_KEY=your_64_hex_character_key
# Optional:
# DB_PATH=/custom/path/pyromodxp.sqlite
# FORCE_GUILD_MEMBERS_INTENT=true   # include GUILD_MEMBERS without the automatic approval check
```

Generate a new encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The bot refuses to start without a valid `DB_ENCRYPTION_KEY`, so user data is never written unencrypted. On the Pi, `.env` is excluded from git sync and should be readable only by its owner (`chmod 600 .env`).

The bot checks the application's flags at startup and only requests the privileged `GUILD_MEMBERS` intent once Discord has approved **Server Members Intent**. While it is unapproved, the bot runs normally without it and rejoin role restore stays inactive; after approval, restart the bot (or redeploy) and the feature activates automatically.

## Local Development

```bash
npm install
npm run build
npm run deploy-commands   # registers slash commands with Discord
npm start                 # runs build/index.js (requires DB_ENCRYPTION_KEY in .env)
```

### Database migration

The bot automatically imports legacy JSON files from `userData/*.json` and `exclusions/*.json` into the encrypted SQLite database the first time it starts (tracked in the `meta` table, idempotent). The legacy files are not deleted automatically; after verifying the encrypted database, encrypt or delete any plaintext JSON backups so no unencrypted user data remains at rest. You can run the migration manually:

```bash
npm run build
npm run migrate           # imports legacy JSON if not already done
npm run migrate -- --force  # re-scans for rows missing from SQLite (never overwrites existing rows)
```

## Docker / Portainer

The image is self-contained (the database volume is the only host mount):

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f
```

- Container: `pyromod-xp` (compose project `pyromod-xp`, service `xp-bot`)
- Persistent data: `/home/d4rk/xp-pyromod/userData` → `/app/userData`
- `restart: always` keeps the container running; the same `docker-compose.yml` can be used as a Portainer stack.

## Deployment (Raspberry Pi)

The repo deploys automatically via GitHub Actions using the self-hosted `pi` runner (`.github/workflows/deploy.yml`):

1. Syncs the repository to `/home/d4rk/xp-pyromod` (preserving `.env` and the encrypted `userData/` directory).
2. Restarts `xp.service`, which runs `docker compose -p pyromod-xp up --build --remove-orphans` in `/home/d4rk/xp-pyromod`.
3. Verifies the container and service are running.

The Pi's `/home/d4rk/xp-pyromod/.env` must contain `DB_ENCRYPTION_KEY`; it is excluded from git and rsync (and should be `chmod 600`). The repo itself contains no user data (user IDs, XP, levels, or exclusions).

`deploy/xp.service` is the systemd unit installed at `/etc/systemd/system/xp.service`; it is enabled at boot and ordered after `network-online.target` and `docker.service`.

## Privacy Policy & Terms of Service

Transparency is key. You can find the full details regarding data handling and usage rules here:

- [Terms of Service](https://d4rrrk.github.io/pyromod-xp/tos)
- [Privacy Policy](https://d4rrrk.github.io/pyromod-xp/privacy-policy/)
