"use strict";

/**
 * Ticket assistant.
 *
 * Two layers:
 *   1. A rule-based triage that always works. It reads the ticket topic,
 *      subject and details, works out which team should own it, and writes a
 *      short reason + summary.
 *   2. An optional LLM pass. Set SG_AI_API_KEY (and optionally
 *      SG_AI_BASE_URL / SG_AI_MODEL) and the same job is done by the model,
 *      with the rules used as the fallback if the request fails.
 *
 * Nothing here sends messages; callers build the card with ui.js.
 */

const { EMOJI } = require("../config");

const API_KEY = (process.env.SG_AI_API_KEY || "").trim();
const BASE_URL = (process.env.SG_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const MODEL = process.env.SG_AI_MODEL || "gpt-4o-mini";
const TIMEOUT = Number(process.env.SG_AI_TIMEOUT || 12000);

const TEAMS = Object.freeze({
  founder: "Founder",
  management: "Management",
  designer: "Designer",
  support: "Support",
});

/** Default owner and wording for each support topic. */
const ROUTES = Object.freeze({
  order: {
    teams: ["designer", "support"],
    reason: "Order work belongs to the design team, with support watching delivery.",
    greeting: "I've routed this to the design team so they can pick it up.",
  },
  payment: {
    teams: ["management", "support"],
    reason: "Payments are checked by management before anything is changed.",
    greeting: "I've passed this to management — payments are verified before any fix is made.",
  },
  package: {
    teams: ["designer", "support"],
    reason: "Package and file issues are fixed by the designer who built the set.",
    greeting: "I've flagged this for the design team so they can check your files.",
  },
  account: {
    teams: ["support"],
    reason: "Account and verification issues are handled by the support team.",
    greeting: "I've sent this to support — they handle Roblox linking and account access.",
  },
  partnership: {
    teams: ["management", "founder"],
    reason: "Partnerships are reviewed by management and the founder.",
    greeting: "I've forwarded this to management so they can review the partnership.",
  },
  report: {
    teams: ["management"],
    reason: "Reports about people or behaviour go straight to management.",
    greeting: "I've escalated this privately to management. Your report stays confidential.",
  },
  general: {
    teams: ["support"],
    reason: "General questions are answered by the support team.",
    greeting: "I've routed this to support, who will answer as soon as they can.",
  },
});

const KEYWORDS = [
  { match: /\b(scam|scammed|scammer|steal|stole|chargeback|fraud)\b/i, teams: ["management", "founder"], reason: "This describes possible fraud, which only management and the founder handle." },
  { match: /\b(refund|charge ?back)\b/i, teams: ["management"], reason: "Refund requests are decided by management, not the design team." },
  { match: /\b(rude|harass|harassment|insult|threat|abuse|bully)\b/i, teams: ["management"], reason: "Behaviour reports are handled by management for privacy." },
  { match: /\b(game ?pass|robux|paid|payment|purchase|receipt)\b/i, teams: ["management", "support"], reason: "This mentions a payment, so management needs to confirm it first." },
  { match: /\b(verify|verification|link|linked|account|login|log in)\b/i, teams: ["support"], reason: "This is about account access or Roblox linking, which support owns." },
  { match: /\b(late|delay|deadline|taking (so )?long|still waiting)\b/i, teams: ["designer", "support"], reason: "This is about delivery timing, so the designer and support are both tagged." },
  { match: /\b(file|download|png|broken|corrupt|template)\b/i, teams: ["designer"], reason: "This is a file or package problem, so the designer who built it is tagged." },
  { match: /\b(partner|partnership|collab|collaboration|sponsor)\b/i, teams: ["management", "founder"], reason: "Partnership and collab requests are reviewed by management and the founder." },
];

function enabled() {
  return Boolean(API_KEY);
}

function condense(value, max = 220) {
  const flat = String(value || "")
    .replace(/```/g, "'''")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return `${stop > 60 ? cut.slice(0, stop + 1) : cut}…`;
}

function unique(list) {
  return [...new Set(list)];
}

/** Rule-based triage. Returns the same shape as the LLM pass. */
function fallback({ category, subject, details }) {
  const route = ROUTES[category] || ROUTES.general;
  let teams = [...route.teams];
  let reason = route.reason;

  const haystack = `${subject || ""} ${details || ""}`;
  for (const rule of KEYWORDS) {
    if (rule.match.test(haystack)) {
      teams = unique([...rule.teams, ...teams]).slice(0, 3);
      reason = rule.reason;
      break;
    }
  }

  return {
    teams,
    reason,
    greeting: route.greeting,
    summary: condense(subject ? `${subject} — ${details}` : details, 240) || "No details were provided.",
    source: "rules",
  };
}

function teamIds(teams, layout) {
  const roles = layout?.roles || {};
  return unique(
    teams
      .map(team => roles[team])
      .filter(Boolean)
  );
}

async function askModel(input) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              "You triage support tickets for SG's Studios, a Roblox clothing design studio.",
              "Return JSON with: teams (array from founder, management, designer, support),",
              "reason (one short sentence, no names), summary (one or two sentences),",
              "greeting (one short friendly sentence addressed to the customer).",
              "Never invent order numbers or promises. Never mention refunds as approved.",
            ].join(" "),
          },
          {
            role: "user",
            content: [
              `Topic: ${input.categoryLabel || input.category}`,
              `Subject: ${input.subject}`,
              `Details: ${input.details}`,
            ].join("\n"),
          },
        ],
      }),
    });
    if (!response.ok) throw new Error(`AI ${response.status}`);
    const body = await response.json();
    const raw = body?.choices?.[0]?.message?.content;
    if (!raw) throw new Error("AI returned no content");
    const parsed = JSON.parse(raw);
    const teams = (Array.isArray(parsed.teams) ? parsed.teams : [])
      .map(team => String(team).toLowerCase())
      .filter(team => TEAMS[team]);
    if (!teams.length) throw new Error("AI returned no valid team");
    return {
      teams: teams.slice(0, 3),
      reason: condense(parsed.reason, 160) || ROUTES[input.category]?.reason || ROUTES.general.reason,
      greeting: condense(parsed.greeting, 180) || ROUTES[input.category]?.greeting || ROUTES.general.greeting,
      summary: condense(parsed.summary, 240) || condense(input.details, 240),
      source: "model",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Work out who owns a ticket and how to describe it.
 * Never throws: falls back to the rule engine.
 */
async function triage(input) {
  const base = fallback(input);
  if (!enabled()) return base;
  try {
    const model = await askModel(input);
    return model;
  } catch (error) {
    console.warn(`[ai] falling back to rules: ${error.message}`);
    return base;
  }
}

/** Short escalation note for a staff request inside a ticket. */
function escalation({ ticket, requestedBy, details }) {
  const base = fallback({
    category: ticket.category,
    subject: ticket.subject,
    details: details || ticket.details,
  });
  const teams = unique(["management", ...base.teams]).slice(0, 3);
  return {
    teams,
    reason: base.reason,
    summary: base.summary,
    greeting: `A staff member was requested for this ticket${requestedBy ? ` by <@${requestedBy}>` : ""}.`,
    source: base.source,
  };
}

/* ------------------------------------------------------------- answering */

/**
 * Small, factual knowledge base. Every entry is deliberately short: the bot is
 * meant to inform, not to chat. Unmatched questions return null so nothing is
 * posted.
 */
const KB = Object.freeze([
  {
    match: /\b(course|learn|teach|tutorial|lesson)\b/i,
    answer: "**Course** · Full course 600 R$ + tax. Open the Course channel for the topics and the start button.",
  },
  {
    match: /\b(price|pricing|cost|how much|rate|rs|robux)\b/i,
    answer:
      "**Pricing** · RP uniform 150 R$ + tax, Race uniform 200 R$ + tax, Staff uniform 150 R$ + tax. Bundles are listed in the Packages channel. Tax is paid on top.",
  },
  {
    match: /\b(pay|payment|deposit|game ?pass|split)\b/i,
    answer:
      "**Payment** · 50% deposit before work starts, 50% on completion. Paid by game pass on the studio's Roblox profile. Never pay outside the pass.",
  },
  {
    match: /\b(refund|cancel|money back)\b/i,
    answer:
      "**Refunds** · No refund once work has started. If the studio cancels your order, the deposit is returned in full. Chargebacks end in a permanent ban.",
  },
  {
    match: /\b(revision|change|edit)\b/i,
    answer: "**Revisions** · 3 changes are included per design. Extra rounds or a full redesign may cost more.",
  },
  {
    match: /\b(deliver|delivery|how long|days|eta|deadline)\b/i,
    answer:
      "**Delivery** · An RP or Staff uniform takes 2–3 days, a Race uniform 3–5 days, bundles 5–10. Timings are estimates and run from the confirmed deposit.",
  },
  {
    match: /\b(file|files|download|png|template|missing)\b/i,
    answer: "**Files** · Templates are sent in your order ticket. If a file is broken or missing, open a support ticket with the order number.",
  },
  {
    match: /\b(verif|verify|verification|link|linked|roblox account|dock)\b/i,
    answer:
      "**Verification** · Press **Verify with Dock** in the Verification channel, finish the steps on the Dock page, then press **Check Verification**. It unlocks ordering.",
  },
  {
    match: /\b(course|learn|teach|tutorial|lesson)\b/i,
    answer: "**Course** · Full course 600 R$ + tax. Open the Course channel for the topics and the start button.",
  },
  {
    match: /\b(career|careers|job|jobs|apply|application|recruit|hiring)\b/i,
    answer:
      "**Careers** · Applications run through the Careers channel or **/careers**. One application at a time; management replies by DM.",
  },
  {
    match: /\b(order|buy|purchase|start)\b/i,
    answer:
      "**Ordering** · Verify first, then open the Store, pick a service and submit your brief with a reference. A private ticket opens with a designer.",
  },
  {
    match: /\b(ticket|support|help)\b/i,
    answer:
      "**Support** · Open one ticket per issue from the Support channel. Choose a topic and fill in the short form. Staff reply in the order tickets arrive.",
  },
]);

function answerFromRules(question) {
  const text = String(question || "");
  for (const entry of KB) {
    if (entry.match.test(text)) return entry.answer;
  }
  return null;
}

/**
 * Reply to a question. Returns null when the bot has nothing useful to add,
 * which is the default for unclear messages.
 */
async function answer({ question, context = "" }) {
  if (!String(question || "").trim()) return null;
  if (!enabled()) {
    const ruled = answerFromRules(question);
    return ruled ? { text: ruled, source: "rules" } : null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT);
    let raw;
    try {
      const response = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.2,
          max_tokens: 160,
          messages: [
            {
              role: "system",
              content: [
                "You are SG's Studios support assistant.",
                "Be formal, neutral and brief. Answer in at most two short sentences.",
                "Only state facts given in the context. Never invent prices, dates or promises.",
                "If the answer is not in the context, reply with exactly: NONE",
              ].join(" "),
            },
            {
              role: "user",
              content: `Context:\n${context}\n\nQuestion: ${question}`,
            },
          ],
        }),
      });
      if (!response.ok) throw new Error(`AI ${response.status}`);
      const body = await response.json();
      raw = body?.choices?.[0]?.message?.content?.trim();
    } finally {
      clearTimeout(timer);
    }

    if (!raw || /^none\b/i.test(raw)) {
      const ruled = answerFromRules(question);
      return ruled ? { text: ruled, source: "rules" } : null;
    }
    return { text: condense(raw, 320), source: "model" };
  } catch (error) {
    console.warn(`[ai] answer fallback: ${error.message}`);
    const ruled = answerFromRules(question);
    return ruled ? { text: ruled, source: "rules" } : null;
  }
}

module.exports = {
  enabled,
  triage,
  escalation,
  answer,
  fallback,
  teamIds,
  TEAMS,
  ROUTES,
  EMOJI,
};
