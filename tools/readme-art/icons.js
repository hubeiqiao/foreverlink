// Shared helpers for the README diagrams. The renderer passes ?icons=<dir URL> and, when a
// logos folder exists, ?logos=<dir URL>&have=<comma-separated slugs>.
const qs = new URLSearchParams(location.search);
const ICONS = (qs.get("icons") || "").replace(/\/$/, "");
const LOGOS = (qs.get("logos") || "").replace(/\/$/, "");
const HAVE = new Set((qs.get("have") || "").split(",").filter(Boolean));
const BAN = `<b class="ban"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg></b>`;
function tile(name, opts = {}) {
  return `<i class="tile${opts.sm ? " sm" : ""}"><span><img src="${ICONS}/${name}.jpg" alt=""></span>${opts.ban ? BAN : ""}</i>`;
}
// A brand mark, or "" when the file is not available.
function mark(slug) {
  return HAVE.has(slug) ? `<img class="mark" src="${LOGOS}/${slug}.svg" alt="">` : "";
}
