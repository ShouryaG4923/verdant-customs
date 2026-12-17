"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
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
const musicPending = require("./musicPending");

const SPOTIFY_ACCENT = 0x1db954;
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const SEARCH_URL = "https://api.spotify.com/v1/search";
const CATALOG_URL = "https://itunes.apple.com/search";
const EMBED_URL = "https://open.spotify.com/embed";
const SPOTIFY_HOSTS = new Set(["open.spotify.com", "play.spotify.com", "spotify.link", "spoti.fi"]);
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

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
    const error = new Error(`Spotify search failed (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }

  const payload = await response.json();
  return { configured: true, track: payload?.tracks?.items?.[0] || null };
}

/*
 * Public catalog fallback: used when Spotify search is unavailable (for
 * example, when the app owner's account cannot use Web API search). Returns
 * the best matching track with artwork and a short preview clip, plus a
 * one-click Spotify search link for the exact title and artist.
 */
async function searchCatalog(query) {
  const url = new URL(CATALOG_URL);
  url.searchParams.set("term", query);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "1");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    throw new Error(`Catalog search failed (HTTP ${response.status}).`);
  }

  const payload = await response.json();
  const item = Array.isArray(payload?.results) ? payload.results[0] : null;
  if (!item || !item.trackName) return null;

  const artwork =
    typeof item.artworkUrl100 === "string" && /^https?:\/\//i.test(item.artworkUrl100)
      ? item.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/i, "/600x600bb.$1")
      : null;

  return {
    name: item.trackName,
    artists: [{ name: item.artistName || "Unknown artist" }],
    album: {
      name: item.collectionName || "Unknown album",
      release_date:
        typeof item.releaseDate === "string"
          ? item.releaseDate.slice(0, 10)
          : "Unknown",
      images: artwork ? [{ url: artwork }] : [],
    },
    external_urls: {},
    preview_url:
      typeof item.previewUrl === "string" && /^https?:\/\//i.test(item.previewUrl)
        ? item.previewUrl
        : null,
    catalog: true,
  };
}

/* ------------------------------------------------------- pasted Spotify links */

function parseSpotifyTarget(value) {
  const text = String(value || "");

  const uriMatch = text.match(/spotify:(track|album|playlist|artist):([A-Za-z0-9]{10,})/i);
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase();
    const id = uriMatch[2];
    return { type, id, url: `https://open.spotify.com/${type}/${id}` };
  }

  const urlMatch = text.match(
    /(?:https?:\/\/)?(?:open|play)\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist|artist)\/([A-Za-z0-9]{10,})/i
  );
  if (urlMatch) {
    const type = urlMatch[1].toLowerCase();
    const id = urlMatch[2];
    return { type, id, url: `https://open.spotify.com/${type}/${id}` };
  }

  const shortMatch = text.match(/(?:https?:\/\/)?(?:spotify\.link|spoti\.fi)\/[A-Za-z0-9_-]+/i);
  if (shortMatch) {
    const raw = shortMatch[0];
    return { short: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` };
  }
  return null;
}

function findSpotifyLink(value) {
  return parseSpotifyTarget(value) ? String(value || "") : null;
}

async function resolveShortSpotifyLink(rawUrl) {
  let current = rawUrl;
  for (let hop = 0; hop < 6; hop += 1) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch (error) {
      return null;
    }
    if (!SPOTIFY_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    const target = parseSpotifyTarget(current);
    if (target?.type) return target;
    if (!target?.short) return null;

    let response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      return null;
    }
    const location = response.headers.get("location");
    if (response.body?.cancel) response.body.cancel().catch(() => null);
    if (!location) return null;
    try {
      current = new URL(location, current).href;
    } catch (error) {
      return null;
    }
  }
  return null;
}

function pickLargestImage(images) {
  if (!Array.isArray(images)) return null;
  const usable = images
    .filter(item => item && typeof item.url === "string" && /^https?:\/\//i.test(item.url))
    .sort(
      (a, b) =>
        (Number(b.maxWidth) || 0) * (Number(b.maxHeight) || 0) -
        (Number(a.maxWidth) || 0) * (Number(a.maxHeight) || 0)
    );
  return usable[0]?.url || null;
}

function previewFrom(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value) ? value : null;
}

async function fetchSpotifyEmbedEntity(type, id) {
  const response = await fetch(`${EMBED_URL}/${type}/${encodeURIComponent(id)}`, {
    headers: {
      "User-Agent": BROWSER_UA,
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Spotify embed request failed (HTTP ${response.status}).`);
  }
  const html = await response.text();
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) throw new Error("Spotify embed page did not contain track data.");
  const data = JSON.parse(match[1]);
  return data?.props?.pageProps?.state?.data?.entity || null;
}

function trackFromEmbedTrack(entity, target) {
  if (!entity || typeof entity.name !== "string") return null;
  const cover = pickLargestImage(entity.visualIdentity?.image);
  const releaseDate =
    typeof entity.releaseDate?.isoString === "string"
      ? entity.releaseDate.isoString.slice(0, 10)
      : "";
  return {
    name: entity.name,
    artists: (entity.artists || [])
      .map(artist => ({ name: artist?.name }))
      .filter(artist => artist.name),
    album: {
      name: "",
      release_date: releaseDate,
      images: cover ? [{ url: cover }] : [],
    },
    external_urls: { spotify: `https://open.spotify.com/track/${target.id}` },
    preview_url: previewFrom(entity.audioPreview?.url),
    link: true,
    collectionName: "",
  };
}

function trackFromEmbedCollection(entity, target) {
  if (!entity) return null;
  const item = (entity.trackList || []).find(
    track =>
      track &&
      typeof track.uri === "string" &&
      track.uri.startsWith("spotify:track:") &&
      track.isPlayable !== false
  );
  if (!item) return null;

  const trackId = item.uri.slice("spotify:track:".length);
  const cover = pickLargestImage(entity.visualIdentity?.image);
  const isAlbum = target.type === "album";
  const releaseDate =
    isAlbum && typeof entity.releaseDate?.isoString === "string"
      ? entity.releaseDate.isoString.slice(0, 10)
      : "";
  return {
    name: item.title || "Spotify Track",
    artists: String(item.subtitle || "")
      .split(",")
      .map(name => name.trim())
      .filter(Boolean)
      .map(name => ({ name })),
    album: {
      name: isAlbum ? entity.name || "" : "",
      release_date: releaseDate,
      images: cover ? [{ url: cover }] : [],
    },
    external_urls: { spotify: `https://open.spotify.com/track/${trackId}` },
    preview_url: previewFrom(item.audioPreview?.url),
    link: true,
    collectionName: isAlbum ? "" : entity.name || "",
  };
}

async function resolveSpotifyLink(input) {
  let target = parseSpotifyTarget(input);
  if (!target) return null;
  if (target.short) target = await resolveShortSpotifyLink(target.short);
  if (!target?.type) return null;

  if (target.type === "artist") {
    return { artist: true, url: target.url };
  }

  const entity = await fetchSpotifyEmbedEntity(target.type, target.id);
  if (target.type === "track") {
    const track = trackFromEmbedTrack(entity, target);
    return track ? { track, url: target.url } : { empty: true, url: target.url };
  }
  const track = trackFromEmbedCollection(entity, target);
  return track ? { track, url: target.url } : { empty: true, url: target.url };
}

function baseContainer() {
  return new ContainerBuilder().setAccentColor(SPOTIFY_ACCENT);
}

function linkErrorContainer(url, note) {
  const container = baseContainer();
  container.addTextDisplayComponents(text("## Spotify Link"));
  container.addTextDisplayComponents(text(note));
  container.addSeparatorComponents(divider());
  if (url && /^https?:\/\//i.test(url)) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(linkButton("Open link", url))
    );
  }
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

async function buildLinkReply(rawText) {
  let resolved = null;
  try {
    resolved = await resolveSpotifyLink(rawText);
  } catch (error) {
    logError("spotify/link", error);
  }

  if (!resolved) {
    const target = parseSpotifyTarget(rawText);
    const url = target?.url || target?.short || null;
    return linkErrorContainer(
      url,
      "I couldn't load that Spotify link right now. Make sure it's a public track, album or playlist link, or search by song name with `/spotify`."
    );
  }
  if (resolved.artist) {
    return {
      content:
        "That's a Spotify artist link. Paste a track, album or playlist link — or search by song name with `/spotify query:<name>`.",
    };
  }
  if (resolved.empty) {
    return linkErrorContainer(
      resolved.url,
      "I couldn't find a playable track in that Spotify link. Try pasting the song's own link."
    );
  }
  return trackContainer(resolved.track, rawText);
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

function trackContainer(track, query, { note = "" } = {}) {
  const artists = (track.artists || []).map(artist => artist.name).filter(Boolean).join(", ");
  const album = track.album || {};
  const image = (album.images || []).find(item => item?.url)?.url || null;
  const releaseDate = album.release_date || "";
  const trackUrl = track.external_urls?.spotify || null;
  const exactSearch = searchUrl(`${track.name || ""} ${artists}`.trim() || query);
  const link = trackUrl || exactSearch;

  const container = baseContainer();
  if (note) {
    container.addTextDisplayComponents(text(note));
  }
  container.addTextDisplayComponents(
    text(`## ${truncate(track.name || "Spotify Track", 200)}`)
  );
  const meta = [`**Artist:** ${truncate(artists || "Unknown artist", 300)}`];
  if (album.name) meta.push(`**Album:** ${truncate(album.name, 300)}`);
  if (releaseDate) meta.push(`**Released:** ${truncate(releaseDate, 40)}`);
  container.addTextDisplayComponents(text(meta.join("\n")));
  if (image && /^https?:\/\//i.test(image)) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(image)
      )
    );
  }
  container.addSeparatorComponents(divider());
  const caption = track.link
    ? `-# Spotify link${track.collectionName ? ` · from ${truncate(track.collectionName, 120)}` : ""}`
    : `-# Top ${track.catalog ? "catalog match" : "Spotify result"} for “${truncate(query, 200)}”`;
  container.addTextDisplayComponents(text(caption));
  const row = new ActionRowBuilder().addComponents(
    linkButton(trackUrl ? "Open in Spotify" : "Search on Spotify", link)
  );
  if (trackUrl && !track.link && searchUrl(query) !== trackUrl) {
    row.addComponents(linkButton("Search more", searchUrl(query)));
  }
  if (
    track.preview_url &&
    /^https?:\/\//i.test(track.preview_url)
  ) {
    const token = musicPending.add({
      title: truncate(track.name || "Spotify Track", 150),
      artist: truncate(artists || "Unknown artist", 150),
      previewUrl: track.preview_url,
    });
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`music:play:${token}`)
        .setLabel("Play in VC")
        .setStyle(ButtonStyle.Success)
    );
  }
  container.addActionRowComponents(row);
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

async function catalogReply(query, note) {
  let match = null;
  try {
    match = await searchCatalog(query);
  } catch (error) {
    logError("spotify/catalog", error);
  }
  if (match) return trackContainer(match, query, { note });
  return fallbackContainer(query, note);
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

  if (findSpotifyLink(query)) {
    if (query.length > 500) {
      return respondError(interaction, "That link is too long — paste the song's own Spotify link.");
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return interaction.editReply(await buildLinkReply(query));
  }

  if (query.length < 2 || query.length > 200) {
    return respondError(interaction, "Enter a song, artist or album between 2 and 200 characters.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!isConfigured()) {
    return interaction.editReply(
      await catalogReply(
        query,
        "Spotify search isn't connected right now, so here's the closest public match with a direct Spotify search."
      )
    );
  }

  try {
    const result = await searchTrack(query);
    if (!result.track) {
      return interaction.editReply(
        await catalogReply(
          query,
          "No exact Spotify track matched, so here's the closest public match with a direct Spotify search."
        )
      );
    }
    return interaction.editReply(trackContainer(result.track, query));
  } catch (error) {
    logError("spotify/search", error);
    const note =
      error.status === 403
        ? "Spotify search is unavailable for this app, so here's the closest public match with a direct Spotify search."
        : "Spotify search is unavailable right now, so here's the closest public match with a direct Spotify search.";
    return interaction.editReply(await catalogReply(query, note));
  }
}

/*
 * When someone pastes a Spotify link in a server channel, reply with the same
 * playable track card (artwork, Open in Spotify and Play in VC buttons).
 */
async function handleLinkMessage(message) {
  const content = message?.content || "";
  if (!findSpotifyLink(content)) return false;
  const payload = await buildLinkReply(content);
  if (!payload) return false;
  await message.channel
    .send(payload)
    .catch(error => logError("spotify/link-message", error));
  return true;
}

module.exports = {
  runSpotify,
  handleLinkMessage,
  findSpotifyLink,
  parseSpotifyTarget,
  resolveSpotifyLink,
  buildLinkReply,
  isConfigured,
  searchTrack,
  searchCatalog,
};
