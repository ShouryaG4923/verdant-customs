"use strict";

const {
  ActionRowBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
} = require("discord.js");
const { env, brandFooter } = require("../config");
const {
  divider,
  linkButton,
  respondError,
  text,
  truncate,
  v2,
} = require("../ui");
const { logError } = require("../logging");

const SPOTIFY_ACCENT = 0x1db954;
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const SEARCH_URL = "https://api.spotify.com/v1/search";

let tokenCache = { value: "", expiresAt: 0 };

function isConfigured() {
  return Boolean(env.spotifyClientId && env.spotifyClientSecret);
}

function searchUrl(query) {
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

async function getAccessToken() {
  if (!isConfigured()) return null;
  if (tokenCache.value && Date.now() < tokenCache.expiresAt) return tokenCache.value;

  const basic = Buffer.from(
    `${env.spotifyClientId}:${env.spotifyClientSecret}`
  ).toString("base64");
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Spotify token request failed (HTTP ${response.status}).`);
  }

  const payload = await response.json();
  if (!payload.access_token) throw new Error("Spotify did not return an access token.");

  const expiresIn = Number(payload.expires_in) || 3600;
  tokenCache = {
    value: payload.access_token,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
  };
  return tokenCache.value;
}

async function searchTrack(query, retried = false) {
  const token = await getAccessToken();
  if (!token) return { configured: false, track: null };

  const url = new URL(SEARCH_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("type", "track");
  url.searchParams.set("limit", "1");
  url.searchParams.set("market", "US");

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 401 && !retried) {
    tokenCache = { value: "", expiresAt: 0 };
    return searchTrack(query, true);
  }
  if (!response.ok) {
    throw new Error(`Spotify search failed (HTTP ${response.status}).`);
  }

  const payload = await response.json();
  return { configured: true, track: payload?.tracks?.items?.[0] || null };
}

function baseContainer() {
  return new ContainerBuilder().setAccentColor(SPOTIFY_ACCENT);
}

function fallbackContainer(query, note) {
  const container = baseContainer();
  const link = searchUrl(query);
  container.addTextDisplayComponents(text("## Spotify Search"));
  container.addTextDisplayComponents(
    text(`${note}\n\n**Search:** ${truncate(query, 300)}`)
  );
  container.addSeparatorComponents(divider());
  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(linkButton("Search on Spotify", link))
  );
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

function trackContainer(track, query) {
  const artists = (track.artists || []).map(artist => artist.name).filter(Boolean).join(", ");
  const album = track.album || {};
  const image = (album.images || []).find(item => item?.url)?.url || null;
  const link = track.external_urls?.spotify || searchUrl(query);
  const releaseDate = album.release_date || "Unknown";
  const trackUrl = track.external_urls?.spotify || null;

  const container = baseContainer();
  container.addTextDisplayComponents(
    text(`## ${truncate(track.name || "Spotify Track", 200)}`)
  );
  container.addTextDisplayComponents(
    text(
      [
        `**Artist:** ${truncate(artists || "Unknown artist", 300)}`,
        `**Album:** ${truncate(album.name || "Unknown album", 300)}`,
        `**Released:** ${truncate(releaseDate, 40)}`,
      ].join("\n")
    )
  );
  if (image && /^https?:\/\//i.test(image)) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(image)
      )
    );
  }
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(`-# Top Spotify result for “${truncate(query, 200)}”`)
  );
  const row = new ActionRowBuilder().addComponents(
    linkButton("Open in Spotify", link)
  );
  if (trackUrl && searchUrl(query) !== trackUrl) {
    row.addComponents(linkButton("Search more", searchUrl(query)));
  }
  container.addActionRowComponents(row);
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

function spotifyActivity(member) {
  const activities = member?.presence?.activities || [];
  return (
    activities.find(
      activity =>
        activity &&
        activity.name === "Spotify" &&
        (activity.details || activity.state)
    ) || null
  );
}

function presenceContainer(member, activity) {
  const title = activity.details || "Spotify";
  const artist = activity.state || "Unknown artist";
  const album = activity.assets?.largeText || "";
  const image = activity.assets?.largeImageURL?.() || null;
  const query = `${title} ${artist}`.trim();
  const link = searchUrl(query);

  const container = baseContainer();
  container.addTextDisplayComponents(text("## Spotify Activity"));
  container.addTextDisplayComponents(
    text(`**${member}** is listening to **${truncate(title, 200)}**.`)
  );
  container.addTextDisplayComponents(
    text(
      [
        `**Track:** ${truncate(title, 200)}`,
        `**Artist:** ${truncate(artist, 300)}`,
        album ? `**Album:** ${truncate(album, 300)}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    )
  );
  if (image && /^https?:\/\//i.test(image)) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(image)
      )
    );
  }
  container.addSeparatorComponents(divider());
  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(linkButton("Find on Spotify", link))
  );
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

function noActivityContainer(member) {
  const container = baseContainer();
  container.addTextDisplayComponents(text("## Spotify Activity"));
  container.addTextDisplayComponents(
    text(`No Spotify listening activity is visible for ${member}.`)
  );
  container.addTextDisplayComponents(
    text("Provide a `query` to search Spotify, or ask them to start listening on Spotify.")
  );
  container.addSeparatorComponents(divider());
  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(linkButton("Open Spotify", "https://open.spotify.com/"))
  );
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

async function runSpotify(interaction, { query: rawQuery = "", user = null } = {}) {
  const query = String(rawQuery || "").trim();

  if (!query && user) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const member = interaction.guild
      ? await interaction.guild.members.fetch(user.id).catch(() => null)
      : null;
    if (!member) {
      return interaction.editReply(
        fallbackContainer(user.tag || user.username || "that user", "That member could not be found.")
      );
    }
    const activity = spotifyActivity(member);
    return interaction.editReply(
      activity ? presenceContainer(member, activity) : noActivityContainer(member)
    );
  }

  if (query.length < 2 || query.length > 200) {
    return respondError(interaction, "Enter a song, artist or album between 2 and 200 characters.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!isConfigured()) {
    return interaction.editReply(
      fallbackContainer(
        query,
        "Spotify API credentials are not configured on this bot, so here is a direct search link."
      )
    );
  }

  try {
    const result = await searchTrack(query);
    if (!result.track) {
      return interaction.editReply(
        fallbackContainer(query, "No matching track was found on Spotify.")
      );
    }
    return interaction.editReply(trackContainer(result.track, query));
  } catch (error) {
    logError("spotify/search", error);
    return interaction.editReply(
      fallbackContainer(query, "Spotify search is unavailable right now, so here is a direct search link.")
    );
  }
}

module.exports = { runSpotify, isConfigured, searchTrack };
