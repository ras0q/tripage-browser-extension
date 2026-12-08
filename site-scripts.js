export const markerFiles = ["marker.js"];
export const markerScriptPrefix = "site:";

export function pageUrl(value) {
  if (!value) return;
  let url;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (["http:", "https:"].includes(url.protocol) && url.hostname !== "chromewebstore.google.com") return url;
}

export function siteAccessPattern(address) {
  const url = pageUrl(address.trim());
  if (!url || url.username || url.password || url.hostname.includes("*")) return;
  return url.origin + "/*";
}

export async function grantedSitePatterns() {
  const { origins = [] } = await chrome.permissions.getAll();
  // Only register explicitly granted hosts. Chrome may also report wildcard grants.
  return origins.filter((pattern) => /^(?:https?|\*):\/\/[^/*]+(?::\*)?\/\*$/.test(pattern));
}

export function sitePatternFor(url, patterns) {
  for (const scheme of [url.protocol, "*:"]) {
    for (const authority of [url.host, url.hostname, url.hostname + ":*"]) {
      const pattern = scheme + "//" + authority + "/*";
      if (patterns.includes(pattern)) return pattern;
    }
  }
}

export function markerRegistration(pattern) {
  return {
    id: markerScriptPrefix + pattern,
    matches: [pattern],
    js: markerFiles,
    persistAcrossSessions: true,
  };
}
