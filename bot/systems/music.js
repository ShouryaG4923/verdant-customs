"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} = require("@discordjs/voice");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionsBitField,
} = require("discord.js");
const { logError } = require("../logging");
const pending = require("./musicPending");

const IDLE_LEAVE_MS = 30_000;
const CONNECT_TIMEOUT_MS = 20_000;
const MAX_QUEUE = 20;

let ffmpegPath = "ffmpeg";
try {
  const bundled = require("ffmpeg-static");
  if (bundled && fs.existsSync(bundled)) ffmpegPath = bundled;
} catch (error) {
  // Fall back to a system ffmpeg on PATH if the bundled binary is unavailable.
}

const sessions = new Map();

function clearIdle(session) {
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
}

function killFfmpeg(session) {
  const proc = session.ffmpeg;
  session.ffmpeg = null;
  if (!proc) return;
  try {
    if (proc.exitCode === null && !proc.killed) proc.kill("SIGKILL");
  } catch (error) {
    // Process already exited.
  }
}

function destroySession(guildId) {
  const session = sessions.get(guildId);
  if (!session) return;
  sessions.delete(guildId);
  session.destroyed = true;
  clearIdle(session);
  killFfmpeg(session);
  try {
    session.player.stop(true);
  } catch (error) {
    logError("music/player-stop", error);
  }
  try {
    session.connection.destroy();
  } catch (error) {
    logError("music/connection-destroy", error);
  }
}

function scheduleIdleLeave(session) {
  if (session.destroyed) return;
  clearIdle(session);
  session.idleTimer = setTimeout(() => {
    session.idleTimer = null;
    if (!session.destroyed && !session.current && session.queue.length === 0) {
      destroySession(session.guildId);
    }
  }, IDLE_LEAVE_MS);
  if (typeof session.idleTimer.unref === "function") session.idleTimer.unref();
}

/*
 * Decode the 30-second preview clip and encode it to Ogg/Opus with ffmpeg's
 * native libopus encoder. Doing the encoding in ffmpeg (instead of the
 * JavaScript opusscript encoder) keeps up on Render's limited CPU, which
 * otherwise starves the audio player and makes it stop after a few frames.
 */
function spawnOggOpus(previewUrl) {
  return spawn(
    ffmpegPath,
    [
      "-hide_banner",
      "-loglevel", "error",
      "-reconnect", "1",
      "-reconnect_streamed", "1",
      "-reconnect_delay_max", "5",
      "-i", previewUrl,
      "-vn",
      "-analyzeduration", "0",
      "-acodec", "libopus",
      "-b:a", "96k",
      "-ar", "48000",
      "-ac", "2",
      "-f", "ogg",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
  );
}

function playNext(session) {
  if (session.destroyed) return;
  const next = session.queue.shift();
  if (!next) {
    session.current = null;
    scheduleIdleLeave(session);
    return;
  }
  session.current = next;
  clearIdle(session);
  killFfmpeg(session);
  console.log(
    `[music] Playing "${next.title} — ${next.artist}" in guild ${session.guildId} (channel ${session.channelId}).`
  );

  const ffmpeg = spawnOggOpus(next.previewUrl);
  session.ffmpeg = ffmpeg;
  let stderr = "";
  if (ffmpeg.stderr) {
    ffmpeg.stderr.on("data", chunk => {
      stderr = `${stderr}${chunk}`.slice(-400);
    });
  }
  ffmpeg.on("error", error => logError(`music/ffmpeg (${ffmpegPath})`, error));
  ffmpeg.on("close", code => {
    if (session.ffmpeg === ffmpeg) session.ffmpeg = null;
    if (code && !session.destroyed) {
      console.warn(
        `[music] ffmpeg exited with code ${code} for "${next.title}": ${stderr.trim()}`
      );
    }
  });

  try {
    const resource = createAudioResource(ffmpeg.stdout, {
      inputType: StreamType.OggOpus,
      metadata: { title: next.title, artist: next.artist },
    });
    session.player.play(resource);
  } catch (error) {
    logError("music/play", error);
    killFfmpeg(session);
    session.current = null;
    if (session.queue.length > 0) playNext(session);
    else scheduleIdleLeave(session);
  }
}

function attachSessionEvents(session) {
  const { player, connection } = session;

  player.on(AudioPlayerStatus.Idle, oldState => {
    if (session.destroyed) return;
    if (session.ffmpeg) killFfmpeg(session);
    if (session.current) {
      const playedSeconds = ((Number(oldState?.playbackDuration) || 0) / 1000).toFixed(1);
      console.log(
        `[music] Finished "${session.current.title} — ${session.current.artist}" in guild ${session.guildId} after ${playedSeconds}s.`
      );
    }
    session.current = null;
    if (session.queue.length > 0) playNext(session);
    else scheduleIdleLeave(session);
  });

  player.on("error", error => {
    logError("music/player", error);
  });

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    if (session.destroyed) return;
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch (error) {
      destroySession(session.guildId);
    }
  });

  connection.on(VoiceConnectionStatus.Destroyed, () => {
    if (sessions.get(session.guildId) !== session) return;
    sessions.delete(session.guildId);
    session.destroyed = true;
    clearIdle(session);
    killFfmpeg(session);
  });
}

async function stopInteraction(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const session = sessions.get(interaction.guildId);
  if (!session) {
    return interaction.editReply({
      content: "I'm not playing anything right now.",
      components: [],
    });
  }
  const voiceChannel = interaction.member?.voice?.channel;
  if (!voiceChannel || voiceChannel.id !== session.channelId) {
    return interaction.editReply({
      content: `Join <#${session.channelId}> to stop playback.`,
      components: [],
    });
  }
  destroySession(interaction.guildId);
  return interaction.editReply({
    content: "Stopped playback and left the voice channel.",
    components: [],
  });
}

async function handlePlay(interaction, token) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guild = interaction.guild;
  if (!guild) {
    return interaction.editReply({
      content: "This only works inside a server.",
      components: [],
    });
  }

  const voiceChannel = interaction.member?.voice?.channel;
  if (!voiceChannel) {
    return interaction.editReply({
      content: "Join a voice channel first, then press **Play in VC** again.",
      components: [],
    });
  }

  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  const permissions = me ? voiceChannel.permissionsFor(me) : null;
  const needed = [
    PermissionsBitField.Flags.ViewChannel,
    PermissionsBitField.Flags.Connect,
    PermissionsBitField.Flags.Speak,
  ];
  if (!permissions || !permissions.has(needed)) {
    return interaction.editReply({
      content: `I need **View Channel**, **Connect** and **Speak** permissions in ${voiceChannel} to play there.`,
      components: [],
    });
  }

  const track = pending.get(token);
  if (!track) {
    return interaction.editReply({
      content: "This track card expired. Run `/spotify` again for a fresh one.",
      components: [],
    });
  }

  let session = sessions.get(guild.id);
  if (session && session.channelId !== voiceChannel.id) {
    const oldChannel = guild.channels.cache.get(session.channelId);
    const listeners = oldChannel
      ? oldChannel.members.filter(member => !member.user.bot).size
      : 0;
    if (listeners > 0) {
      return interaction.editReply({
        content: `I'm already playing in <#${session.channelId}>. Join that channel or run \`/stop\` there first.`,
        components: [],
      });
    }
    destroySession(guild.id);
    session = null;
  }
  if (session && session.connection.state.status === VoiceConnectionStatus.Destroyed) {
    sessions.delete(guild.id);
    session = null;
  }

  if (session && session.queue.length >= MAX_QUEUE) {
    return interaction.editReply({
      content: "The queue is full right now — wait for a few previews to finish.",
      components: [],
    });
  }

  if (!session) {
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
    });
    const player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
        // Tolerate up to ~5s of packet gaps (slow first fetch on Render) instead
        // of stopping playback after the default 5 missed 20ms frames.
        maxMissedFrames: 250,
      },
    });
    session = {
      guildId: guild.id,
      channelId: voiceChannel.id,
      connection,
      player,
      queue: [],
      current: null,
      ffmpeg: null,
      idleTimer: null,
      destroyed: false,
    };
    attachSessionEvents(session);
    connection.subscribe(player);
    sessions.set(guild.id, session);

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, CONNECT_TIMEOUT_MS);
    } catch (error) {
      logError("music/connect", error);
      destroySession(guild.id);
      return interaction.editReply({
        content: `I couldn't connect to ${voiceChannel}. Check that I can **View Channel**, **Connect** and **Speak** there, then try again.`,
        components: [],
      });
    }
  }

  clearIdle(session);
  const startNow = !session.current && session.player.state.status === AudioPlayerStatus.Idle;
  session.queue.push(track);
  if (startNow) playNext(session);

  const label = `**${track.title} — ${track.artist}**`;
  const content = startNow
    ? `Playing ${label} in ${voiceChannel}.\n-# 30-second preview clip.`
    : `Queued ${label} in ${voiceChannel} (position ${session.queue.length}).`;

  return interaction.editReply({
    content,
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("music:stop")
          .setLabel("Stop & Leave")
          .setStyle(ButtonStyle.Danger)
      ),
    ],
  });
}

async function handleButton(interaction) {
  const parts = interaction.customId.split(":");
  if (parts[1] === "stop") return stopInteraction(interaction);
  if (parts[1] === "play") return handlePlay(interaction, parts[2]);
  return undefined;
}

function handleVoiceStateUpdate(oldState, newState, client) {
  const guild = newState.guild || oldState.guild;
  if (!guild) return;
  const session = sessions.get(guild.id);
  if (!session) return;

  const botId = client?.user?.id;
  if (
    botId &&
    oldState.id === botId &&
    oldState.channelId === session.channelId &&
    newState.channelId !== session.channelId
  ) {
    destroySession(guild.id);
    return;
  }

  if (newState.channelId === session.channelId || oldState.channelId === session.channelId) {
    const channel = guild.channels.cache.get(session.channelId);
    if (!channel) return;
    const humans = channel.members.filter(member => !member.user.bot).size;
    if (humans === 0) destroySession(guild.id);
  }
}

module.exports = {
  handleButton,
  handleVoiceStateUpdate,
  stopInteraction,
  sessions,
};
