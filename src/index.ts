import { Client, ChannelType, GuildChannel, BaseInteraction, TextChannel, ChatInputCommandInteraction, ThreadChannel, EmbedBuilder, User, VoiceState, MessageFlags, IntentsBitField } from "discord.js";
import { GatewayIntentBits } from "discord-api-types/v10";
import {
  UserData,
  getAllUsers,
  getUser,
  getUserRank,
  addXP,
  setUserLevel,
  saveUserProgress,
  getLeaderboardUsers,
  saveRanks,
  addExcludedUserIds,
  closeDatabase,
} from "./db";
const dotenv = require('dotenv');

dotenv.config({ quiet: true });

const guildId = process.env.GUILD_ID as string;
const clientId = process.env.CLIENT_ID as string;
const modBotCommands = process.env.MOD_BOT_COMMANDS as string;
const botCommands = process.env.BOT_COMMANDS as string;
const token = process.env.BOT_TOKEN as string;

if (!guildId) throw new Error("Guild ID not defined in .env");
if (!clientId) throw new Error("Client ID not defined in .env");
if (!modBotCommands) throw new Error("Mod bot commands not defined in .env");
if (!botCommands) throw new Error("Bot commands not defined in .env");
if (!token) throw new Error("Token not defined in .env");

const xpAmount = 2 * 1 // amount of xp to reward
const boosterAmount = 2 * 2 // amount of xp to reward members/boosters

const boosterRole = '879208362615660605';
const memberRole = '991035937544896572';
const twitchRole = '1336122168706207784';

// Non-privileged intents. GuildMembers is added later at login only if Discord
// has approved the privileged Server Members Intent for this application.
const baseIntents =
  GatewayIntentBits.GuildModeration |
  GatewayIntentBits.GuildIntegrations |
  GatewayIntentBits.GuildMessageReactions |
  GatewayIntentBits.GuildMessageTyping |
  GatewayIntentBits.GuildMessages |
  GatewayIntentBits.GuildWebhooks |
  GatewayIntentBits.Guilds |
  GatewayIntentBits.GuildVoiceStates;

const client = new Client({
  allowedMentions: {
    parse: [],
    repliedUser: false,
    roles: [],
    users: [],
  },
  intents: baseIntents,
});

function isChannelPartOfStaffCategory(channel: GuildChannel): boolean {
  switch (channel.id) {
    case "1208857141394411537": // mod commands
      return true;
    default:
      const parent = channel.parent;
      return parent ? isChannelPartOfStaffCategory(parent) : false;
  }
}

function isInteractionOutsideStaffCategory(interaction: BaseInteraction): boolean {
  return interaction.channel ? !isChannelPartOfStaffCategory(interaction.channel as GuildChannel) : false;
}

const COMMAND_exclusions = async (interaction: ChatInputCommandInteraction) => {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command must be used in a server!", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.member?.user.id !== "492041819446575115") {
    await interaction.reply({
      content: "You don't have permission to use this command.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  // staff IDs to filter (mod leaderboard)
  const TARGET_ROLE_IDS = [
    "885732929161011252", // Server Staff
    "885733761134759957", // Other Staff
    "897673280369090602", // Brainlet
  ];

  // fetch all members from the guild
  const members = await interaction.guild.members.fetch();

  // filter members who have any of the target roles
  const filteredMembers = members.filter(member =>
    TARGET_ROLE_IDS.some(roleId => member.roles.cache.has(roleId))
  );

  // add them to the exclusions table (used by the mod leaderboard)
  const added = addExcludedUserIds([...filteredMembers.keys()]);

  await interaction.reply({
    content: `✅ Added ${filteredMembers.size} staff members to the exclusion list (${added} new).`,
  });
};

const COMMAND_leaderboard = async (interaction: ChatInputCommandInteraction) => {
  if (interaction && interaction.channel) {
    if (interaction.channel.id === '874784242557653023') {

    } else if (interaction.channel.id !== '1353874751352995840') { // bot commands channel
      interaction.reply({
        content: 'You can only use this command in <#1353874751352995840>',
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  }

  // defer reply for time to fetch data
  await interaction.deferReply();

  // users not in the exclusions table, sorted by level desc then XP desc
  const filteredRankArray = getLeaderboardUsers({ onlyExcluded: false });

  // assign and persist ranks
  filteredRankArray.forEach((user: UserData, index: number) => {
    user.rank = index + 1;
  });
  saveRanks(filteredRankArray.map((user) => ({ id: user.id, rank: user.rank as number })));

  // create leaderboard content
  const topThree = filteredRankArray.slice(0, 3);
  const rest = filteredRankArray.slice(3, 10);

  const topThreeContent = topThree
    .map((user, index) => `**#${index + 1} <@${user.id}>**\nLevel: ${user.level}\nXP: ${user.xp}`)
    .join("\n\n");

  const leaderboardContent = rest
    .map((user, index) => `#${index + 4} <@${user.id}> | Level: ${user.level} | XP: ${user.xp}`)
    .join("\n");

  // build the embed
  const embed = {
    color: 0xFFD700, // Gold color
    title: "🏆 Leaderboard 🏆",
    description: "Here are the top players in the server!",
    fields: [
      { name: "🥇 Top 3 Players", value: topThreeContent || "No players yet!", inline: false },
      { name: "Other Rankings", value: leaderboardContent || "No other players ranked yet!", inline: false },
    ],
    timestamp: new Date().toISOString(),
    footer: {
      text: "Keep grinding to climb the leaderboard!",
    },
  };

  // send the embed (no deferred reply needed)
  await interaction.editReply({
    content: '',
    embeds: [embed],
  });
};

const COMMAND_modleaderboard = async (interaction: ChatInputCommandInteraction) => {
  if (interaction && interaction.channel) {
    if (interaction.channel.id === '874784242557653023') {

    } else if (interaction.channel.id !== '1353874751352995840') { // bot commands channel
      interaction.reply({
        content: 'You can only use this command in <#1353874751352995840>',
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  }

  // only users in the exclusions table, sorted by level desc then XP desc
  const filteredRankArray = getLeaderboardUsers({ onlyExcluded: true });

  // assign and persist ranks
  filteredRankArray.forEach((user: UserData, index: number) => {
    user.rank = index + 1;
  });
  saveRanks(filteredRankArray.map((user) => ({ id: user.id, rank: user.rank as number })));

  // create leaderboard content
  const topThree = filteredRankArray.slice(0, 3);
  const rest = filteredRankArray.slice(3, 10);

  const topThreeContent = topThree
    .map((user: UserData, index: number) => `**#${index + 1} <@${user.id}>**\nLevel: ${user.level}\nXP: ${user.xp}`)
    .join("\n\n");

  const leaderboardContent = rest
    .map((user: UserData, index: number) => `#${index + 4} <@${user.id}> | Level: ${user.level} | XP: ${user.xp}`)
    .join("\n");

  // build the embed
  const embed = {
    color: 0xFFD700, // Gold color
    title: "🏆 Mod Leaderboard 🏆",
    description: "Here are the top ranked staff and brainlet members!",
    fields: [
      { name: "🥇 Top 3 Mods", value: topThreeContent || "No mods ranked yet!", inline: false },
      { name: "Other Rankings", value: leaderboardContent || "No other mods ranked yet!", inline: false },
    ],
    timestamp: new Date().toISOString(),
    footer: {
      text: "Keep grinding to climb the mod leaderboard!",
    },
  };

  // send the embed (no deferred reply needed)
  interaction.reply({
    embeds: [embed],
  });
};

const COMMAND_givexp = async (interaction: ChatInputCommandInteraction) => {
  if (interaction && interaction.channel) {
    if (interaction.channel.id === '874784242557653023') {

    } else {
      interaction.reply({
        content: "You don't have permission to use this command.",
        flags: MessageFlags.Ephemeral
      })
      return;
    }
  }

  const userId = interaction.options.getString('userid', true);
  const amount = interaction.options.getInteger('xp', true);

  await updateXP(userId, amount);

  await interaction.reply({
    content: `Successfully gave ${amount} XP for user <@${userId}>.`,
    ephemeral: false
  });
};

const COMMAND_setlevel = async (interaction: ChatInputCommandInteraction) => {
  if (interaction && interaction.channel) {
    if (interaction.channel.id === '874784242557653023') {

    } else {
      interaction.reply({
        content: "You don't have permission to use this command.",
        flags: MessageFlags.Ephemeral
      })
      return;
    }
  }

  const userId = interaction.options.getString('userid', true);
  const level = interaction.options.getInteger('level', true);

  // create the user with the given level if needed, otherwise update their level
  setUserLevel(userId, level);
  await updateLevel(userId);

  await interaction.reply({
    content: `Successfully set Level ${level} for user <@${userId}>.`,
    ephemeral: false
  });
};

const COMMAND_level = async (interaction: ChatInputCommandInteraction) => {
  if (interaction && interaction.channel) {
    if (interaction.channel.id === '874784242557653023') {

    } else if (interaction.channel.id !== '1353874751352995840') { // bot commands channel
      interaction.reply({
        content: 'You can only use this command in <#1353874751352995840>',
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  }

  await interaction.deferReply();

  // get the target user (optional input), default to the command user
  const targetUser = interaction.options.getUser("user") || interaction.user;
  const targetUserId = targetUser.id;

  // fetch the target user's data and rank (across all tracked users)
  const userData = getUser(targetUserId);
  const userRank = getUserRank(targetUserId);

  if (!userData) {
    await interaction.editReply({
      content: `${
        targetUser === interaction.user
          ? "You have no level data yet. Start interacting to gain XP!"
          : `${targetUser.username} has no level data yet.`
      }`
    });
    return;
  }

  // build the embed
  const embed = {
    color: 0x00FF00, // Green color
    title: `${targetUser.username}'s Profile`,
    thumbnail: {
      url: targetUser.displayAvatarURL(), // profile picture
    },
    fields: [
      { name: "Level", value: userData.level.toString(), inline: true },
      { name: "XP", value: userData.xp.toString(), inline: true },
      { name: "Rank", value: `#${userRank}`, inline: true },
    ],
    timestamp: new Date().toISOString(),
    footer: {
      text: "Keep leveling up to climb the leaderboard!",
    },
  };

  // reply with the embed
  await interaction.editReply({
    embeds: [embed],
  });
};

async function updateXP(userId: string, amount: number) {
  // add XP, creating the user with level 1 / 0 XP first if they don't exist yet
  addXP(userId, amount);
}

interface Milestone {
  level: string;
  id: string; // Role ID
}

const milestones: Milestone[] = [
  { level: '5', id: '1353900276158955571' },
  { level: '10', id: '1353900328780566628' },
  { level: '15', id: '1355249867722592369' },
  { level: '20', id: '1353900370115690587' },
  { level: '30', id: '1353900382916448306' },
  { level: '40', id: '1353900397244186735' },
  { level: '50', id: '1353900414398890115' },
  { level: '60', id: '1353900431595667466' },
  { level: '70', id: '1353900443998097541' },
  { level: '80', id: '1353900457801814058' },
  { level: '90', id: '1353900468006289498' },
  { level: '100', id: '1353900481961000971' },
];

/** Returns the highest milestone role the given level qualifies for. */
function getMilestoneForLevel(level: number): Milestone | undefined {
  let best: Milestone | undefined;
  for (const milestone of milestones) {
    const milestoneLevel = parseInt(milestone.level, 10);
    if (milestoneLevel <= level && (!best || milestoneLevel > parseInt(best.level, 10))) {
      best = milestone;
    }
  }
  return best;
}

async function assignRole(userId: string, milestoneId: string, previousMilestoneId: any, guild: any) {
  const member = await guild.members.fetch(userId);

  // add the current milestone role if the user doesn't have it
  if (!member.roles.cache.has(milestoneId)) {
    await member.roles.add(milestoneId);
  }

  // remove the previous milestone role if it exists and the user has it
  if (previousMilestoneId && member.roles.cache.has(previousMilestoneId)) {
    await member.roles.remove(previousMilestoneId);
  }
}


async function updateLevel(userId: string) {
  const userData = getUser(userId);
  if (!userData) return;

  // calculate next level XP
  const nextLevelXp = (userData.level ?? 1) * 100;

  // level-up logic
  if (userData.xp >= nextLevelXp) {
    userData.level++;
    userData.xp = 0; // Reset XP after leveling up
  }

  // persist level/XP changes (rank is left untouched)
  saveUserProgress(userData.id, userData.xp, userData.level);

  // milestone roles assignment
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    console.log("Guild is undefined!");
    return;
  }

  const milestone = milestones.find(m => parseInt(m.level) === userData.level);
  if (!milestone) return;

  const previousMilestone5 = milestones.find(m => parseInt(m.level) === userData.level - 5);
  const previousMilestone10 = milestones.find(m => parseInt(m.level) === userData.level - 10);

  let previousMilestoneId: string | null = null;
  if (milestone !== milestones[0]) {
    const previousMilestone =
      milestone === milestones[1] || milestone === milestones[2] || milestone === milestones[3]
        ? previousMilestone5
        : previousMilestone10;
    previousMilestoneId = previousMilestone ? previousMilestone.id : null;
  }

  try {
    await assignRole(userId, milestone.id, previousMilestoneId, guild);
  } catch (error) {
    console.error(`Failed to update milestone roles for user ${userId}:`, error);
  }
}

// Restore the milestone role a member has earned when they (re)join the server
client.on("guildMemberAdd", async (member) => {
  if (member.guild.id !== guildId) return;

  try {
    const userData = getUser(member.id);
    if (!userData) return;

    const milestone = getMilestoneForLevel(userData.level);
    if (!milestone) return;

    // Give them the role for their current tier if they don't already have it
    if (!member.roles.cache.has(milestone.id)) {
      await member.roles.add(milestone.id);
    }

    // Remove any lower milestone roles so they only keep the tier they've earned
    const targetLevel = parseInt(milestone.level, 10);
    const lowerRoleIds = milestones
      .filter(m => parseInt(m.level, 10) < targetLevel)
      .map(m => m.id)
      .filter(roleId => member.roles.cache.has(roleId));
    if (lowerRoleIds.length > 0) {
      await member.roles.remove(lowerRoleIds);
    }
  } catch (error) {
    console.error(`Failed to restore milestone role for user ${member.id}:`, error);
  }
});

const cooldowns = new Map()

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.member && message.member.roles.cache.has('1355615190665924698')) return;
  if (message.channel.isThread()) return;
  if (message.channel.isVoiceBased()) return;

  const cooldown = 2 * 1000
  const messageTime = cooldowns.get(message.author.id) || 0;

  if (Date.now() - messageTime < cooldown) {
    return;
  }
  
  if (message.member?.roles.cache.has(boosterRole) || message.member?.roles.cache.has(memberRole) || message.member?.roles.cache.has(twitchRole)) {
    await updateXP(message.author.id, boosterAmount);
    await updateLevel(message.author.id);
  } else {
    await updateXP(message.author.id, xpAmount);
    await updateLevel(message.author.id);
  }
  cooldowns.set(message.author.id, Date.now());
});

const voiceTimers: Map<string, NodeJS.Timeout> = new Map();

client.on("voiceStateUpdate", async (oldState: VoiceState, newState: VoiceState) => {
  const stateMember = newState.member || oldState.member;
  if (!stateMember || !stateMember.user) return;
  
  const userId = stateMember.user.id;
  const restrictedRoleId = '1355615190665924698';

  if (!oldState.channelId && newState.channelId) {
    if (stateMember.roles.cache.has(restrictedRoleId)) return;

    if (!voiceTimers.has(userId)) {
      const timer = setInterval(async () => {
        const currentMember = newState.guild.members.cache.get(userId);
        
        if (
          !currentMember || 
          !currentMember.voice.channel ||
          currentMember.voice.channel.members.size < 2 ||
          currentMember.roles.cache.has(restrictedRoleId)
        ) {
          return;
        }

        if (currentMember.roles.cache.has(boosterRole) || currentMember.roles.cache.has(memberRole) || currentMember.roles.cache.has(twitchRole)) {
          await updateXP(userId, 60);
          await updateLevel(userId);
        } else {
          await updateXP(userId, 30);
          await updateLevel(userId);
        }
      }, 60000 * 15);
      voiceTimers.set(userId, timer);
    }
  }

  if (oldState.channelId && !newState.channelId) {
    if (voiceTimers.has(userId)) {
      const timer = voiceTimers.get(userId);
      if (timer) {
        clearInterval(timer);
        voiceTimers.delete(userId);
      }
    }
  }
});

// Terrible Command Handler

client.on("interactionCreate", async (interaction) => {
  if (interaction.isChatInputCommand()) {
    try {
      // Slash Commands
      switch (interaction.commandName) {
        case "leaderboard":
          await COMMAND_leaderboard(interaction);
          return
        case "modleaderboard":
          await COMMAND_modleaderboard(interaction);
          return;
        case "level":
          await COMMAND_level(interaction);
          return;
        case "givexp":
          await COMMAND_givexp(interaction);
          return;
        case "setlevel":
          await COMMAND_setlevel(interaction);
          return;
        case "exclusions":
          await COMMAND_exclusions(interaction);
          return;
        default:
          await interaction.reply({
            content: "Unknown command.",
          });
      }
    } catch (error) {
      try {
        await interaction.reply({
          content: "An error has occured.",
          ephemeral: isInteractionOutsideStaffCategory(interaction),
        });
      } catch {
        await interaction.editReply({
          content: "An error has occured",
        });
      }
      console.error(error);
    }
  }
});

// When bot is ready
(client as any).once("clientReady", () => {
  console.log(`${client.user?.username} is ready.`);
});

// Close the SQLite database cleanly on shutdown
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    closeDatabase();
    process.exit(0);
  });
}

// The Server Members Intent is privileged. Check the application's flags first so we
// only request it when Discord has approved it (or when forced via env); otherwise the
// bot logs in without it and join-role restore stays inactive until approval.
async function hasGuildMembersIntentAccess(): Promise<boolean> {
  if (String(process.env.FORCE_GUILD_MEMBERS_INTENT).toLowerCase() === "true") {
    return true;
  }

  try {
    const response = await fetch("https://discord.com/api/v10/applications/@me", {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!response.ok) {
      console.warn(
        `[bot] Could not check Server Members Intent approval (HTTP ${response.status}); running without it.`
      );
      return false;
    }
    const application = (await response.json()) as { flags?: number };
    const flags = Number(application.flags ?? 0);
    const gatewayGuildMembers = 1 << 14;
    const gatewayGuildMembersLimited = 1 << 15;
    return (flags & (gatewayGuildMembers | gatewayGuildMembersLimited)) !== 0;
  } catch (error) {
    console.warn(
      "[bot] Could not check Server Members Intent approval; running without it:",
      error instanceof Error ? error.message : error
    );
    return false;
  }
}

async function startBot(): Promise<void> {
  if (await hasGuildMembersIntentAccess()) {
    (client.options as any).intents = new IntentsBitField(
      baseIntents | GatewayIntentBits.GuildMembers
    ).freeze();
    console.log("[bot] Server Members Intent approved - join-role restore is active.");
  } else {
    console.warn(
      "[bot] Server Members Intent is not approved for this application yet. Running without it; " +
        "join-role restore will activate automatically once Discord approves the intent (restart the bot afterwards)."
    );
  }

  await client.login(token);
}

startBot().catch((error) => {
  console.error("Failed to log in to Discord:", error);
  process.exit(1);
});
