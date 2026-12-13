"use strict";

/*
 * Dock (https://dock.gg) verification bridge.
 *
 * Dock issues a workspace API key plus a project id (PID). The bot asks Dock
 * whether a Discord member has completed verification in that project, and if
 * not, hands back the URL the member should open.
 *
 * DOCK_API_KEY  - workspace token
 * DOCK_PID      - project id, e.g. PID-xxxxxxxxxxxx
 * DOCK_API_URL  - optional base override (default https://api.dock.gg)
 */

const { logError } = require("../logging");

const API_KEY = (process.env.DOCK_API_KEY || "").trim();
const PID = (process.env.DOCK_PID || "").trim();
const BASE = (process.env.DOCK_API_URL || "https://api.dock.gg").trim().replace(/\/+$/, "");

function configured() {
  return Boolean(API_KEY && PID);
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "X-Project-Id": PID,
        Accept: "application/json",
        "content-type": "application/json",
        ...(options.headers || {}),
      },
    });
    const body = await response.text();
    let json = null;
    try {
      json = body ? JSON.parse(body) : null;
    } catch {
      json = null;
    }
    return { ok: response.ok, status: response.status, json, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask Dock about a member.
 * Returns { available, verified, url, reason }.
 * `available: false` means Dock could not be reached, so callers can fall back
 * to the local role flow instead of blocking the member.
 */
async function status(discordId, username) {
  if (!configured()) return { available: false, reason: "not-configured" };

  try {
    const result = await request(
      `/v1/projects/${encodeURIComponent(PID)}/members/${encodeURIComponent(discordId)}`
    );

    if (result.ok || result.status === 200) {
      const data = result.json || {};
      const verified = Boolean(
        data.verified ?? data.isVerified ?? data.verification?.verified ?? data.status === "verified"
      );
      return {
        available: true,
        verified,
        url: data.verificationUrl || data.verifyUrl || data.url || "",
        reason: verified ? "verified" : (data.status || "pending"),
      };
    }

    if (result.status === 404) {
      // Unknown member: send them to the Dock verification page.
      return { available: true, verified: false, url: `${BASE}/verify?pid=${encodeURIComponent(PID)}`, reason: "unknown-member" };
    }

    logError("dock/status", new Error(`HTTP ${result.status}: ${result.body.slice(0, 200)}`));
    return { available: false, reason: `http-${result.status}` };
  } catch (error) {
    logError("dock/status", error);
    return { available: false, reason: "network" };
  }
}

module.exports = { configured, status, PID };
