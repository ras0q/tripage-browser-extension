import {
  grantedSitePatterns, markerFiles, markerRegistration, markerScriptPrefix, pageUrl, siteAccessPattern, sitePatternFor,
} from "./site-scripts.js";
import { belongsToPage, loadPageData, savePageData, trustedStorage } from "./page-storage.js";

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

async function handlePageMessage(message, url) {
  await trustedStorage;
  const allowed = sitePatternFor(url, await grantedSitePatterns());
  if (!allowed) return { enabled: false };

  if (message.type === "set-page-data") {
    await savePageData(url.origin, message);
    return { enabled: true };
  }
  const [stored, ignore] = await Promise.all([loadPageData(url.origin), selectorsForHost(url.hostname)]);
  return { enabled: true, stored, ignore };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!["get-page-data", "set-page-data"].includes(message?.type)
      || sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) return;
  const url = pageUrl(sender.url);
  if (!url || sender.origin !== url.origin) return;

  handlePageMessage(message, url).then(sendResponse, (error) => {
    console.error(error);
    sendResponse({ error: error.message });
  });
  return true;
});

async function applyToOpenTabs(patterns) {
  if (!patterns.length) return;
  const tabs = await chrome.tabs.query({ status: "complete", discarded: false });
  await Promise.all(tabs.map(async ({ id, url: value }) => {
    const url = pageUrl(value);
    if (url && sitePatternFor(url, patterns)) {
      await chrome.scripting.executeScript({ target: { tabId: id }, files: markerFiles });
    }
  }));
}

let sync = Promise.resolve();
function syncMarkers({ reloadOpenTabs = false } = {}) {
  sync = sync.catch(console.error).then(async () => {
    await trustedStorage;
    const wanted = (await grantedSitePatterns()).map(markerRegistration);
    const registered = (await chrome.scripting.getRegisteredContentScripts())
      .filter(({ id }) => id.startsWith(markerScriptPrefix));
    const ids = registered.filter(({ id }) => !wanted.some((script) => script.id === id)).map(({ id }) => id);
    const registrations = wanted.filter(({ id }) => !registered.some((script) => script.id === id));
    if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
    if (registrations.length) await chrome.scripting.registerContentScripts(registrations);
    await applyToOpenTabs((reloadOpenTabs ? wanted : registrations).flatMap(({ matches }) => matches));
  });
  return sync;
}

async function notifyPages(type, shouldNotify) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(async ({ id, url: value }) => {
    const url = pageUrl(value);
    if (!shouldNotify(url)) return;
    try {
      await chrome.tabs.sendMessage(id, { type }, { frameId: 0 });
    } catch (error) {
      // Tabs that have no TriPage script, or close during notification, have no receiver.
      if (!/Receiving end does not exist|No tab with id|message port closed/i.test(error.message)) throw error;
    }
  }));
}

function start() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);
  syncMarkers({ reloadOpenTabs: true }).catch(console.error);
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);

chrome.action.onClicked.addListener((tab) => {
  const pattern = siteAccessPattern(tab.url ?? "");
  // Request before yielding so Chrome can use the gesture from the toolbar click.
  if (pattern) chrome.permissions.request({ origins: [pattern] }).catch(console.error);
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
});

chrome.permissions.onAdded.addListener(() => {
  syncMarkers({ reloadOpenTabs: true }).catch(console.error);
});

async function handleRevocation() {
  // Chrome can hide the revoked tab's URL, so include tabs whose URL is unavailable.
  const patterns = await grantedSitePatterns();
  await Promise.all([
    notifyPages("page-access-changed", (url) => !url || !sitePatternFor(url, patterns)),
    syncMarkers(),
  ]);
}

chrome.permissions.onRemoved.addListener(() => handleRevocation().catch(console.error));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const keys = Object.keys(changes).filter((key) => key.startsWith("read:") || key.startsWith("ignored-list:"));
  if (keys.length) {
    notifyPages("page-data-changed", (url) => url && keys.some((key) => belongsToPage(key, url.origin)))
      .catch(console.error);
  }
});
