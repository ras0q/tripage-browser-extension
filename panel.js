import { onSiteToggle, renderPanel } from "./panel-view.js";
import { closeRuleReport, openRuleReport, receiveSelectorResult } from "./rule-report.js";
import { markerFiles, registerMarker, siteConfiguration } from "./site-scripts.js";
const connectionName = "list-read-panel";
let site;
let session;
let windowId;
let refreshVersion = 0;
let changingSite = false;
let view = { phase: "loading" };

function show(nextView = view) {
  view = nextView;
  renderPanel({ ...view, currentSite: site, changingSite }, { setItemRead, setListIgnored, reportList });
}

function setItemRead(key, read) {
  session?.port.postMessage({ type: "set-read", key, read });
}

function setListIgnored(key, ignored) {
  session?.port.postMessage({ type: "set-list-ignored", key, ignored });
}

function reportList(key) {
  if (session && site?.enabled) openRuleReport({ key, hostname: site.hostname, port: session.port });
}

function disconnect() {
  const previous = session;
  session = undefined;
  closeRuleReport();
  previous?.port.disconnect();
}

function connect(tabId) {
  const port = chrome.tabs.connect(tabId, { name: connectionName, frameId: 0 });
  const activeSession = { tabId, port };
  session = activeSession;

  port.onMessage.addListener((message) => {
    if (session !== activeSession) return;
    if (message.type === "items") {
      show({ phase: "ready", entries: message.entries, lists: message.lists, error: message.error });
    } else if (message.type === "list-selector-result") {
      receiveSelectorResult(message);
    }
  });
  port.onDisconnect.addListener(() => {
    const connectionFailed = Boolean(chrome.runtime.lastError);
    if (session !== activeSession) return;
    session = undefined;
    closeRuleReport();
    show({ phase: connectionFailed ? "disconnected" : "loading" });
  });
}

async function siteForTab(tab) {
  const url = tab?.url && new URL(tab.url);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.hostname === "chromewebstore.google.com") return;

  const configuration = siteConfiguration(`${url.protocol}//${url.hostname}/*`);
  const { setting, permission } = configuration;
  const [settings, granted] = await Promise.all([
    chrome.storage.local.get(setting),
    chrome.permissions.contains(permission),
  ]);

  return {
    tabId: tab.id,
    hostname: url.hostname,
    enabled: settings[setting] === true && granted,
    ...configuration,
  };
}

async function refresh({ inject = false } = {}) {
  // Only the latest tab lookup can replace the current view.
  const version = ++refreshVersion;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const nextSite = await siteForTab(tab);
  if (version !== refreshVersion) return;

  windowId = tab?.windowId;
  site = nextSite;
  if (!site?.enabled) {
    disconnect();
    show({ phase: site ? "disabled" : "unsupported" });
    return;
  }
  if (!inject && session?.tabId === site.tabId) {
    show();
    return;
  }

  const { tabId } = site;
  disconnect();
  show({ phase: "loading" });
  if (inject) {
    await chrome.scripting.executeScript({ target: { tabId }, files: markerFiles });
    if (version !== refreshVersion) return;
  }
  connect(tabId);
}

async function enableSite(site) {
  if (!await chrome.permissions.request(site.permission)) return false;
  await registerMarker(site);
  await chrome.storage.local.set({ [site.setting]: true });
  return true;
}

async function disableSite({ permission, setting, scriptId }) {
  await chrome.storage.local.remove(setting);
  const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] });
  if (scripts.length) await chrome.scripting.unregisterContentScripts({ ids: [scriptId] });
  await chrome.permissions.remove(permission);
}

function reportError(error) {
  console.error(error);
  show({ phase: "failed" });
}

async function toggleSite() {
  if (!site || changingSite) return;
  const target = site;
  changingSite = true;
  show();
  try {
    if (target.enabled) {
      await disableSite(target);
      await refresh();
    } else if (await enableSite(target)) {
      await refresh({ inject: true });
    } else if (site === target) {
      show({ phase: "permissionDenied" });
    }
  } catch (error) {
    await refresh().catch(console.error);
    reportError(error);
  } finally {
    changingSite = false;
    show();
  }
}

onSiteToggle(toggleSite);
chrome.tabs.onActivated.addListener((tab) => {
  if (windowId !== undefined && tab.windowId !== windowId) return;
  disconnect();
  site = undefined;
  show({ phase: "loading" });
  refresh().catch(reportError);
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId === site?.tabId && (change.url || change.status === "complete")) {
    refresh().catch(reportError);
  }
});
refresh({ inject: true }).catch(reportError);
