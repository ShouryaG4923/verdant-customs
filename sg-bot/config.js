"use strict";

const path = require("node:path");

const env = (key, fallback = "") => process.env[key] ?? fallback;

const SITE = (env("SG_SITE_URL") || "https://sgstudios.com").replace(/\/+$/, "");
const ASSET_BASE = (
  env("SG_ASSET_BASE") ||
  "https://raw.githubusercontent.com/ShouryaG4923/sgs-studios-bot/main/public/assets/sg"
).replace(/\/+$/, "");
const asset = (key, file) => env(key) || `${ASSET_BASE}/${file}`;

const EMOJI = Object.freeze({
  ticket: "<:ticket:1578761725149323355>",
  verified: "<:verified:1578761658078204014>",
  check: "<:check:1578761739942625361>",
  cross: "<:cross:1578761749811822673>",
  warning: "<:warning:1578761663035867166>",
  info: "<:info:1578761679192334396>",
  plus: "<:plus:1578761697454461009>",
  arrow: "<:arrow:1578761730312634479>",
  bell: "<:bell:1578761732690673765>",
  announcements: "<:announcements:1578761727716364338>",
  fire: "<:fire:1578761668173766817>",
  designer: "<:designer:1578761752751902720>",
  customer: "<:customer:1578763414095011960>",
  client: "<:client:1578763404984975410>",
  support: "<:support:1578763463168102400>",
  staff: "<:staff:1578761705360592968>",
  owner: "<:owner:1578761692521824426>",
  founder: "<:founder:1578761670841335989>",
  manager: "<:manager:1578763434936500335>",
  activity: "<:activity:1578763273627635784>",
  news: "<:news:1578763288206901435>",
  orderstatus: "<:orderstatus:1578763294104223815>",
  dot: "<:dot:1578761762826747944>",
  active: "<:active:1578761767666843728>",
  bot: "<:bot:1578761737623179415>",
  uniformdesigner: "<:uniformdesigner:1578763389109411850>",
  clothingteacher: "<:clothingteacher:1578763317378547732>",
  staffteam: "<:staffteam:1578763458566946836>",
  xmas_snowflake: "<:xmas_snowflake:1578761848755327057>",
  xmas_gift: "<:xmas_gift:1578761902757118072>",
  xmas_star: "<:xmas_star:1578761859186696212>",
  xmas_tree: "<:xmas_tree:1578761796511072316>",
  xmas_santa: "<:xmas_santa:1578761835367243869>",
  xmas_beanie: "<:xmas_beanie:1578761866371661987>",
  xmas_candy_cane: "<:xmas_candy_cane:1578761885052837948>",
  xmas_sparkle: "<:xmas_sparkle:1578761856573509712>",
  xmas_ornament: "<:xmas_ornament:1578761822314561546>",
  xmas_bell: "<:xmas_bell:1578761869215146004>",
  xmas_heart: "<:xmas_heart:1578761914434060298>",
  xmas_fireworks: "<:xmas_fireworks:1578761900362047548>",
  xmas_calendar: "<:xmas_calendar:1578761877318803570>",
  xmas_letter: "<:xmas_letter:1578761803133878322>",
  xmas_snowman: "<:xmas_snowman:1578761854065451108>",
  xmas_house: "<:xmas_house:1578761922386333726>",
  xmas_hot_cocoa: "<:xmas_hot_cocoa:1578761919697915966>",
  xmas_cookie: "<:xmas_cookie:1578761891101020422>",
  xmas_candy: "<:xmas_candy:1578761882565611651>",
  xmas_gingerbread: "<:xmas_gingerbread:1578761908759175238>",
  xmas_sleigh: "<:xmas_sleigh:1578761843076366347>",
  xmas_reindeer: "<:xmas_reindeer:1578761832598999193>",
  xmas_stocking: "<:xmas_stocking:1578761793872855150>",
  xmas_wreath: "<:xmas_wreath:1578761799489163265>",
  xmas_lights: "<:xmas_lights:1578761806271488160>",
  xmas_mistletoe: "<:xmas_mistletoe:1578761812046909490>",
  xmas_mitten: "<:xmas_mitten:1578761814672679002>",
  xmas_moon: "<:xmas_moon:1578761817193320559>",
  xmas_north_pole: "<:xmas_north_pole:1578761819676348517>",
  xmas_party_hat: "<:xmas_party_hat:1578761827934929028>",
  xmas_pinecone: "<:xmas_pinecone:1578761829964976199>",
  xmas_santa_hat: "<:xmas_santa_hat:1578761837971906681>",
  xmas_sled: "<:xmas_sled:1578761840731619438>",
  xmas_snow_cloud: "<:xmas_snow_cloud:1578761845940949052>",
  xmas_snowglobe: "<:xmas_snowglobe:1578761851389477034>",
  xmas_bow: "<:xmas_bow:1578761871819939880>",
  xmas_bulb: "<:xmas_bulb:1578761874474799295>",
  xmas_candle: "<:xmas_candle:1578761880028061797>",
  xmas_chimney: "<:xmas_chimney:1578761888219664497>",
  xmas_elf_hat: "<:xmas_elf_hat:1578761893626126586>",
  xmas_fireplace: "<:xmas_fireplace:1578761897245937796>",
  xmas_gifts: "<:xmas_gifts:1578761905894465566>",
  xmas_gingerbread_house: "<:xmas_gingerbread_house:1578761911619813406>",
  xmas_holly: "<:xmas_holly:1578761917265084506>",
  xmas_ice_skate: "<:xmas_ice_skate:1578761924848656464>",
  xmas_icicles: "<:xmas_icicles:1578761927327227904>",
  xmas_jingle_bells: "<:xmas_jingle_bells:1578761930011574502>",
  xmas_stars: "<:xmas_stars:1578761861858332722>",
});

function emoji(name) {
  return EMOJI[name] || "";
}

const BRAND = Object.freeze({
  name: "SG's Studios",
  short: "SG'S STUDIOS",
  tagline: "Design that defines you.",
  footer: "SG'S STUDIOS · CLOTHING ORDERS",
  color: 0xe81d1e,
  dark: 0x0b0b0d,
  green: 0x22c55e,
  amber: 0xf59e0b,
  red: 0xef4444,
  blue: 0x3b82f6,
  invite: "https://discord.gg/MaTeSVhjtZ",
  logo: asset("SG_LOGO_URL", "logo.png"),
  banner: asset("SG_BANNER_URL", "banner.jpg"),
  footerImage: asset("SG_FOOTER_URL", "footer.png"),
});

const GUILD_ID = env("SG_GUILD_ID", "1578369138731122719");
const OWNER_ID = env("SG_OWNER_ID", "1018449614854176868");
const REQUIRE_VERIFIED = env("SG_REQUIRE_VERIFIED", "true") !== "false";
const DEFAULT_TAX = Math.max(0, Math.min(100, Number(env("SG_DEFAULT_TAX", "30")) || 30));
const DESIGNER_SHARE_PERCENT = Math.max(
  0,
  Math.min(100, Number(env("SG_DESIGNER_SHARE", "50")) || 50)
);
const DESIGNER_WEEKLY_QUOTA = Math.max(0, Number(env("SG_DESIGNER_QUOTA", "3")) || 3);

const ROLE_NAMES = Object.freeze({
  founder: "Founder",
  management: "Management",
  designer: "Designer",
  support: "Support",
  packer: "Packer",
  premium: "Premium",
  verified: "Verified",
  customer: "Customer",
});

const STAFF_ROLE_NAMES = Object.freeze([ROLE_NAMES.management, ROLE_NAMES.designer]);

const LAYOUT = Object.freeze({
  version: 6,
  categories: {
    home: "🏠・Home",
    studio: "🎨・SG's Studios",
    marketplace: "🛍️・Marketplace",
    community: "💬・Community",
    orders: "🧾・Order Tickets",
    support: "🎫・Support Tickets",
  },
  channels: {
    home: "home",
    store: "store",
    packages: "packages",
    supporters: "supporters",
    newsletter: "newsletter",
    community: "community",
    events: "events",
    services: "services",
    course: "course",
    feedback: "feedback",
    portfolio: "portfolio",
    chat: "chat",
    media: "media",
    commands: "commands",
    support: "support",
    careers: "careers",
    staffChat: "staff-chat",
    orderLogs: "order-logs",
    botLogs: "bot-logs",
  },
  // Existing channels from the first layout are renamed and moved instead of duplicated.
  legacy: {
    dashboard: "home",
    announcements: "newsletter",
    welcome: "community",
    general: "chat",
    suggestions: "supporters",
    orderHere: "services",
    vouch: "portfolio",
    reviews: "feedback",
  },
});

const PRICE = "100–120 R$ + tax";
const PRICE_SINGLE = "85 R$ + tax";
const PAYMENT_SPLIT = "50% deposit · 50% on completion";
const REVISIONS = "3 changes included";

const SERVICES = Object.freeze([
  {
    key: "uniform",
    label: "Uniform Set",
    description: "Full set — top and bottom",
    price: PRICE,
    emoji: EMOJI.uniformdesigner,
  },
  {
    key: "set",
    label: "Shirt & Pants Set",
    description: "Matching shirt and pants set",
    price: PRICE,
    emoji: EMOJI.designer,
  },
  {
    key: "hoodie",
    label: "Hoodie / Jacket",
    description: "Hoodie, jacket or layered top",
    price: PRICE,
    emoji: EMOJI.clothingteacher,
  },
  {
    key: "shirt",
    label: "Shirt Only",
    description: "A single shirt design",
    price: PRICE_SINGLE,
    emoji: EMOJI.designer,
  },
  {
    key: "pants",
    label: "Pants Only",
    description: "A single pants design",
    price: PRICE_SINGLE,
    emoji: EMOJI.uniformdesigner,
  },
  {
    key: "group",
    label: "Group Uniform",
    description: "Matching sets for a group — bulk discounts",
    price: PRICE,
    emoji: EMOJI.staffteam,
  },
  {
    key: "other",
    label: "Other / Custom",
    description: "Something else — tell us what you need",
    price: "Custom quote",
    emoji: EMOJI.plus,
  },
]);

const SERVICE_STATUS = Object.freeze({
  open: { label: "Open", emoji: EMOJI.active },
  delayed: { label: "Delayed", emoji: EMOJI.warning },
  closed: { label: "Closed", emoji: EMOJI.cross },
});

/**
 * Marketplace bundles. Each bundle maps to a service so the order ticket still
 * carries the service the designer works from.
 */
const BUNDLES = Object.freeze([
  {
    key: "starter",
    label: "Starter Piece",
    short: "Starter",
    service: "shirt",
    price: PRICE_SINGLE,
    tagline: "One piece, done properly.",
    days: "2-3 days",
    revisions: "2 revisions",
    emoji: EMOJI.designer,
    includes: [
      "One shirt **or** one pants",
      "Front and back design",
      "Colours matched to your reference",
      "PNG upload plus the project file",
    ],
  },
  {
    key: "signature",
    label: "Signature Set",
    short: "Signature",
    service: "set",
    price: PRICE,
    tagline: "The full outfit, top to bottom.",
    days: "3-5 days",
    revisions: "3 revisions",
    emoji: EMOJI.uniformdesigner,
    popular: true,
    includes: [
      "Matching shirt and pants set",
      "Custom shading and fabric detail",
      "Colour variants for the same design",
      "PNG upload plus the project file",
    ],
  },
  {
    key: "duo",
    label: "Duo Bundle",
    short: "Duo",
    service: "uniform",
    price: "190 R$ + tax",
    tagline: "Two matching sets, one theme.",
    days: "5-7 days",
    revisions: "4 revisions",
    emoji: EMOJI.staffteam,
    includes: [
      "Two full sets sharing one theme",
      "One redesign of either set",
      "Matching accessories on request",
      "Saves 20 R$ against two sets",
    ],
  },
  {
    key: "squad",
    label: "Squad Bundle",
    short: "Squad",
    service: "group",
    price: "From 450 R$ + tax",
    tagline: "A whole group, dressed as one.",
    days: "7-10 days",
    revisions: "8 revisions",
    emoji: EMOJI.customer,
    includes: [
      "Five full sets with rank variations",
      "Matching group logo",
      "Priority slot in the order queue",
      "Bulk rate for anything extra",
    ],
  },
]);

/** Optional extras a customer can add to any bundle. */
const ADDONS = Object.freeze([
  { key: "rush", label: "Rush delivery", note: "Ready within 24 hours", price: "+30%" },
  { key: "revision", label: "Extra revision", note: "One more round of changes", price: "+15 R$" },
  { key: "gfx", label: "GFX promo render", note: "A poster of your finished set", price: "+40 R$" },
  { key: "logo", label: "Matching logo", note: "Group or team mark for the set", price: "+25 R$" },
]);

const DATA_FILE = env("SG_DATA_FILE", path.join(__dirname, "data", "store.json"));

module.exports = {
  BRAND,
  PRICE,
  PRICE_SINGLE,
  PAYMENT_SPLIT,
  REVISIONS,
  EMOJI,
  emoji,
  GUILD_ID,
  OWNER_ID,
  REQUIRE_VERIFIED,
  DEFAULT_TAX,
  DESIGNER_SHARE_PERCENT,
  DESIGNER_WEEKLY_QUOTA,
  ROLE_NAMES,
  STAFF_ROLE_NAMES,
  LAYOUT,
  SERVICES,
  SERVICE_STATUS,
  BUNDLES,
  ADDONS,
  DATA_FILE,
  SITE,
};
