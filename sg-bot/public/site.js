"use strict";

// API base — same origin as the SPA.
const API_BASE = "api/studio";
const AUTH_LOGIN = "api/auth/login";
const AUTH_ME = "api/me";

const storeGrid = document.getElementById("pricing-grid");
const portfolioGrid = document.getElementById("portfolio-grid");
const reviewsTrack = document.getElementById("reviews-track");
const reviewsDots = document.getElementById("reviews-dots");
const orderForm = document.getElementById("order-form");
const orderStatus = document.getElementById("order-status");
const loginBtn = document.getElementById("login-btn");
const loginForm = document.getElementById("login-form");
const loginStatus = document.getElementById("login-status");
const loginCode = document.getElementById("login-code");
const accountLoggedOut = document.getElementById("account-logged-out");
const accountLoggedIn = document.getElementById("account-logged-in");
const accountName = document.getElementById("account-name");
const accountOrders = document.getElementById("account-orders");
const accountPayments = document.getElementById("account-payments");
const logoutBtn = document.getElementById("logout-btn");
const brandEls = document.querySelectorAll(".brand-name");
const yearEl = document.getElementById("year");

// Footer year
if (yearEl) yearEl.textContent = new Date().getFullYear();

// ---- HTTP helpers -----------------------------------------------------------

async function request(path, options = {}) {
  const url = new URL(path, window.location.origin).toString();
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(body || `HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

function friendlyError(err) {
  const msg = String(err && err.message ? err.message : err);
  if (msg.toLowerCase().includes("unauthorized") || msg.includes("401")) return "Session expired. Please sign in again.";
  if (msg.toLowerCase().includes("not found") || msg.includes("404")) return "The requested resource could not be found.";
  return msg || "Something went wrong. Please try again.";
}

function showStatus(el, text, isError = false) {
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#e81d1d" : "#22c55e";
}

// ---- Data loading ----------------------------------------------------------

async function loadCatalog() {
  try {
    const services = await request(`${API_BASE}/catalog`);
    renderStore(services);
  } catch (err) {
    console.error("Failed to load catalog:", err);
    storeGrid.innerHTML = `<p class="muted">Unable to load store data right now.</p>`;
  }
}

function renderStore(services) {
  storeGrid.innerHTML = "";
  (services || []).forEach((service) => {
    const card = document.createElement("article");
    card.className = "card pricing-card fade";
    card.innerHTML = `
      <h3>${escapeHtml(service.label || "Service")}</h3>
      <p class="price">${escapeHtml(service.price || "")}</p>
      <p class="muted">${escapeHtml(service.description || "")}</p>
    `;
    storeGrid.appendChild(card);
  });
}

async function loadReviews() {
  try {
    const reviews = await request(`${API_BASE}/reviews`);
    renderReviews(reviews);
  } catch (err) {
    console.error("Failed to load reviews:", err);
    reviewsTrack.innerHTML = `<p class="muted">Unable to load reviews right now.</p>`;
  }
}

function renderReviews(reviews) {
  reviewsTrack.innerHTML = "";
  if (!reviews || !reviews.length) {
    reviewsTrack.innerHTML = `<article class="card review-card"><p class="review-text">No reviews yet.</p></article>`;
    return;
  }
  reviews.forEach((review, idx) => {
    const article = document.createElement("article");
    article.className = "card review-card fade";
    article.innerHTML = `
      <p class="review-text">${escapeHtml(review.text || "")}</p>
      <p class="review-meta muted">— ${escapeHtml(review.name || "Customer")}</p>
    `;
    reviewsTrack.appendChild(article);
  });
  if (reviewsDots) {
    reviews.forEach((_, idx) => {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.setAttribute("aria-label", `Review ${idx + 1}`);
      reviewsDots.appendChild(dot);
    });
  }
}

async function loadPortfolio() {
  try {
    const images = await request(`${API_BASE}/portfolio`);
    renderPortfolio(images);
  } catch (err) {
    console.error("Failed to load portfolio:", err);
    portfolioGrid.innerHTML = `<p class="muted">Unable to load portfolio images right now.</p>`;
  }
}

function renderPortfolio(images) {
  portfolioGrid.innerHTML = "";
  (images || []).forEach((src) => {
    const figure = document.createElement("figure");
    figure.className = "portfolio-item fade";
    figure.innerHTML = `<img src="${escapeHtml(src)}" alt="Portfolio item" loading="lazy" />`;
    portfolioGrid.appendChild(figure);
  });
}

// ---- Auth ------------------------------------------------------------------

async function loadSession() {
  try {
    const user = await request(AUTH_ME);
    renderAccountLoggedIn(user);
  } catch (err) {
    // Not logged in — keep logged-out state visible.
    renderAccountLoggedOut();
  }
}

function renderAccountLoggedIn(user) {
  accountLoggedOut.hidden = true;
  accountLoggedIn.hidden = false;
  if (accountName) accountName.textContent = user.name || user.username || "User";
  renderAccountLists(user);
}

function renderAccountLoggedOut() {
  accountLoggedOut.hidden = false;
  accountLoggedIn.hidden = true;
}

async function renderAccountLists(user) {
  try {
    const orders = await request(`${API_BASE}/orders`);
    accountOrders.innerHTML = "";
    (orders || []).forEach((o) => {
      const li = document.createElement("li");
      li.textContent = `${o.service || "Order"} — ${o.status || "pending"}`;
      accountOrders.appendChild(li);
    });
  } catch (e) {
    accountOrders.innerHTML = `<li class="muted">Unable to load orders.</li>`;
  }

  try {
    const payments = await request(`${API_BASE}/payments`);
    accountPayments.innerHTML = "";
    (payments || []).forEach((p) => {
      const li = document.createElement("li");
      li.textContent = `${escapeHtml(p.description || "Payment")} — ${escapeHtml(p.amount || "")}`;
      accountPayments.appendChild(li);
    });
  } catch (e) {
    accountPayments.innerHTML = `<li class="muted">Unable to load payments.</li>`;
  }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const code = loginCode.value.trim();
  if (!code) return;

  try {
    await request(AUTH_LOGIN, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    loginCode.value = "";
    showStatus(loginStatus, "Signed in successfully.", false);
    await loadSession();
  } catch (err) {
    showStatus(loginStatus, friendlyError(err), true);
  }
}

if (loginForm) loginForm.addEventListener("submit", handleLoginSubmit);

if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    try {
      await request("api/auth/logout", { method: "POST" });
    } catch (e) {
      /* ignore */
    }
    renderAccountLoggedOut();
  });
}

if (loginBtn) {
  loginBtn.addEventListener("click", () => {
    // Trigger Discord /login via the bot UI flow; code entry happens on site.
    document.getElementById("account").scrollIntoView({ behavior: "smooth" });
  });
}

// ---- Order form ------------------------------------------------------------

async function handleOrderSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector("button[type='submit']");
  const original = btn.textContent;

  const payload = {
    action: "create_order",
    service: form.elements["service"].value,
    description: form.elements["description"].value,
    reference: form.elements["reference"].value,
    budget: Number(form.elements["budget"].value || 0),
  };

  btn.disabled = true;
  btn.textContent = "Submitting…";
  showStatus(orderStatus, "");

  try {
    await request(`${API_BASE}/action`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showStatus(orderStatus, "Order submitted successfully!", false);
    form.reset();
  } catch (err) {
    showStatus(orderStatus, friendlyError(err), true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

if (orderForm) orderForm.addEventListener("submit", handleOrderSubmit);

// ---- Navigation ------------------------------------------------------------

function smoothScrollTo(target) {
  const el = document.getElementById(target.replace(/^#/, ""));
  if (el) el.scrollIntoView({ behavior: "smooth" });
}

function setupNavigation() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener("click", (ev) => {
      const href = el.getAttribute("href");
      if (href && href.startsWith("#")) {
        ev.preventDefault();
        history.pushState(null, "", href);
        smoothScrollTo(href);
      }
    });
  });
}

window.addEventListener("popstate", () => {
  const id = window.location.hash.replace(/^#/, "") || "home";
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth" });
});

// ---- Intersection observer for fade-in -------------------------------------

function setupReveal() {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1 }
  );

  document.querySelectorAll(".fade").forEach((el) => observer.observe(el));
}

// ---- Init ------------------------------------------------------------------

function init() {
  setupNavigation();
  setupReveal();
  loadCatalog();
  loadReviews();
  loadPortfolio();
  loadSession();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

// ---- Helpers ---------------------------------------------------------------

function escapeHtml(text) {
  if (!text) return "";
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}