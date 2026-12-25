# Pyrocord XP Bot

Simple, no-nonsense leveling for Discord. The bot tracks voice channel (VC) time and message activity to award XP, levels, leaderboard ranks, and milestone roles.

## Features

- **Message XP** — earns XP per message with a short per-user cooldown (shorter messages are not stored, only IDs/XP/level).
- **Voice XP** — earns XP while actively in a VC with at least one other member, awarded every 15 minutes.
- **Role bonuses** — members with booster/member/twitch roles earn bonus XP.
- **Slash commands** — level profiles, leaderboards, admin XP/level tools, and staff exclusion management.
- **Milestone roles** — automatically assigns and upgrades roles at levels 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, and 100.
- **Rejoin role restore** — when a member leaves and rejoins, their saved level is checked and their earned milestone role is restored automatically.
- **SQLite database** — all XP/level data lives in a single SQLite file (`userData/pyromodxp.sqlite`) for easy management and backups. Existing JSON data (`userData/*.json`, `exclusions/*.json`) is migrated automatically on first start and left on disk as a backup.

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
- **Data:** Strictly stores Discord User IDs, XP, Level, and Rank. No message content is ever logged or saved.
- **Database:** [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) with WAL mode. Tables: `users`, `exclusions`, `meta`.
- **Database location:** `userData/pyromodxp.sqlite` by default (override with the `DB_PATH` environment variable). In Docker this sits on the persistent `/home/d4rk/xp-pyromod/userData` volume mount.
- **Intents:** Requires `GUILD_MESSAGES`, `GUILDS`, `GUILD_VOICE_STATES`, and related non-privileged intents. `GUILD_MEMBERS` is used for rejoin role restore and is a privileged intent: if Discord has not approved it yet, the bot automatically logs in without it and the rejoin restore feature stays inactive until approval (enable **Server Members Intent** in the Discord Developer Portal once approved, then restart the bot).

## Environment Variables

Create a `.env` file in the project root:

```env
GUILD_ID=your_guild_id
CLIENT_ID=your_application_id
BOT_TOKEN=your_bot_token
MOD_BOT_COMMANDS=your_mod_commands_channel_id
BOT_COMMANDS=your_bot_commands_channel_id
# Optional:
# DB_PATH=/custom/path/pyromodxp.sqlite
# FORCE_GUILD_MEMBERS_INTENT=true   # include GUILD_MEMBERS without the automatic approval check
```

The bot checks the application's flags at startup and only requests the privileged `GUILD_MEMBERS` intent once Discord has approved **Server Members Intent**. While it is unapproved, the bot runs normally without it and rejoin role restore stays inactive; after approval, restart the bot (or redeploy) and the feature activates automatically.

## Local Development

```bash
npm install
npm run build
npm run deploy-commands   # registers slash commands with Discord
npm start                 # runs build/index.js
```

### Database migration

The bot automatically imports legacy JSON files from `userData/*.json` and `exclusions/*.json` into SQLite the first time it starts (tracked in the `meta` table, idempotent, originals untouched). You can run it manually:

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

1. Syncs the repository to `/home/d4rk/xp-pyromod` (preserving `.env`, `userData/`, and `userData.zip`).
2. Restarts `xp.service`, which runs `docker compose -p pyromod-xp up --build --remove-orphans` in `/home/d4rk/xp-pyromod`.
3. Verifies the container and service are running.

`deploy/xp.service` is the systemd unit installed at `/etc/systemd/system/xp.service`; it is enabled at boot and ordered after `network-online.target` and `docker.service`.

## Privacy Policy & Terms of Service

Transparency is key. You can find the full details regarding data handling and usage rules here:

- [Terms of Service](https://d4rrrk.github.io/pyromod-xp/tos)
- [Privacy Policy](https://d4rrrk.github.io/pyromod-xp/privacy-policy/)
