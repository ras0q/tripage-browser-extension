import { enabledSitePrefix, markerFiles, registerMarker, siteConfiguration } from "./site-scripts.js";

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
