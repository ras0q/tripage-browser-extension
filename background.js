import { enabledSitePrefix, markerFiles, registerMarker, siteConfiguration } from "./site-scripts.js";

let hostRules;

async function loadHostRules() {
  const response = await fetch(chrome.runtime.getURL("rules/hosts.json"));
  if (!response.ok) throw new Error("Could not read packaged host rules: " + response.status);
  const rules = await response.json();
  if (!rules || Array.isArray(rules) || typeof rules !== "object") {
    throw new Error("Packaged host rules must be an object keyed by hostname.");
  }
  return rules;
}

async function selectorsForHost(hostname) {
  const rules = await (hostRules ??= loadHostRules());
  if (!Object.hasOwn(rules, hostname)) return [];
  const ignore = rules[hostname]?.ignore;
  if (!Array.isArray(ignore) || !ignore.every((selector) => typeof selector === "string" && selector.trim())) {
    throw new Error("Invalid ignore selectors for " + hostname);
  }
  return ignore;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "get-host-rules" || sender.id !== chrome.runtime.id || !sender.tab || !sender.url) return;
  const url = new URL(sender.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  selectorsForHost(url.hostname).then(
    (ignore) => sendResponse({ ignore }),
    (error) => {
      console.error(error);
      sendResponse({ error: "Could not load packaged site rules." });
    },
  );
  return true;
});

function reportFailures(results) {
  for (const result of results) {
    if (result.status === "rejected") console.error(result.reason);
  }
}

async function applyToOpenTabs(pattern) {
  const tabs = await chrome.tabs.query({ url: pattern, status: "complete", discarded: false });
  const results = await Promise.allSettled(tabs.map(({ id }) =>
    chrome.scripting.executeScript({ target: { tabId: id }, files: markerFiles }),
  ));
  reportFailures(results);
}

function enabledPatterns(settings) {
  return Object.keys(settings)
    .filter((key) => key.startsWith(enabledSitePrefix) && settings[key] === true)
    .map((key) => key.slice(enabledSitePrefix.length));
}

async function restoreEnabledSites() {
  const settings = await chrome.storage.local.get(null);
  const results = await Promise.allSettled(enabledPatterns(settings).map(async (pattern) => {
    const site = siteConfiguration(pattern);
    if (!await chrome.permissions.contains(site.permission)) return;
    await registerMarker(site);
    await applyToOpenTabs(pattern);
  }));
  reportFailures(results);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
  restoreEnabledSites().catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  restoreEnabledSites().catch(console.error);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const [key, change] of Object.entries(changes)) {
    if (key.startsWith(enabledSitePrefix) && change.newValue === true) {
      applyToOpenTabs(key.slice(enabledSitePrefix.length)).catch(console.error);
    }
  }
});
