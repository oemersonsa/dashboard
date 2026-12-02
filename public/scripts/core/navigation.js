const screens = new Set(["hub", "dashboard", "connections", "account", "more", "backups", "reports"]);
const tabs = new Set(["overview", "analytics", "entries", "projection", "calculator", "roas", "orders", "returnsAnalysis"]);

/* Telas antigas de evolução foram consolidadas na análise de vendas. */
const TAB_ALIASES = {
  daily: "analytics",
  weekly: "analytics",
  platforms: "analytics",
  comparison: "analytics",
  trends: "analytics"
};

export function normalizeTab(tab) {
  return TAB_ALIASES[tab] || tab;
}

export function readRoute(hash) {
  const [path, query = ""] = String(hash || "").replace(/^#\/?/, "").split("?");
  const [screen, rawTab] = path.split("/");
  if (!screens.has(screen)) return null;
  const tab = normalizeTab(rawTab);
  const month = new URLSearchParams(query).get("month");
  return { screen, tab: tabs.has(tab) ? tab : "overview", month };
}
export function routeHash(screen, tab, month) {
  return `#/${screen}${screen === "dashboard" ? `/${tab}` : ""}?${new URLSearchParams({ month })}`;
}
