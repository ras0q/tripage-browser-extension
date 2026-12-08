import { onSiteToggle, renderPanel } from "./panel-view.js";
import { closeRuleReport, openRuleReport, receiveSelectorResult } from "./rule-report.js";
import { grantedSitePatterns, markerFiles, pageUrl, sitePatternFor } from "./site-scripts.js";
const connectionName = "list-read-panel";
let site;
let session;
let windowId;
let refreshVersion = 0;
let changingSite = false;
let activeTabId;
let view = { phase: "loading" };

function show(nextView = view) {
  view = nextView;
  renderPanel({ ...view, currentSite: site, changingSite }, { setItemRead, changeListStatus, reportList });
}

function setItemRead(key, read) {
  session?.port.postMessage({ type: "set-read", key, read });
}

function changeListStatus(key, status) {
  session?.port.postMessage({ type: "change-list-status", key, status });
}

function reportList(key) {
  if (session && site) openRuleReport({ key, hostname: site.hostname, port: session.port });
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

async function refresh() {
  // Only the latest tab lookup can replace the current view.
  const version = ++refreshVersion;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = pageUrl(tab?.url);
  const pattern = url && sitePatternFor(url, await grantedSitePatterns());
  if (version !== refreshVersion) return;

  windowId = tab?.windowId;
  activeTabId = tab?.id;
  site = pattern ? { hostname: url.hostname, pattern } : undefined;
  if (!site) {
    disconnect();
    show({ phase: activeTabId === undefined || (tab.url && !url) ? "unsupported" : "needsAccess" });
    return;
  }
  if (session?.tabId === activeTabId) {
    show();
    return;
  }

  disconnect();
  show({ phase: "loading" });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: markerFiles });
  if (version === refreshVersion) connect(tab.id);
}

function reportError(error) {
  console.error(error);
  show({ phase: "failed" });
}

async function disableSite() {
  if (!site || changingSite) return;
  const tabId = activeTabId;
  changingSite = true;
  show();
  try {
    const removed = await chrome.permissions.remove({ origins: [site.pattern] });
    if (!removed) throw new Error("Chrome did not remove the site permission.");
    await refresh();
  } catch (error) {
    console.error(error);
    if (activeTabId === tabId) show({ phase: "failed" });
  } finally {
    changingSite = false;
    show();
  }
}

onSiteToggle(disableSite);
chrome.tabs.onActivated.addListener((tab) => {
  if (windowId !== undefined && tab.windowId !== windowId) return;
  disconnect();
  site = undefined;
  show({ phase: "loading" });
  refresh().catch(reportError);
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId === activeTabId && (change.url || change.status === "complete")) {
    refresh().catch(reportError);
  }
});
chrome.permissions.onAdded.addListener(() => { refresh().catch(reportError); });
chrome.permissions.onRemoved.addListener(() => { refresh().catch(reportError); });
refresh().catch(reportError);
