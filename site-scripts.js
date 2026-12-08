export const markerFiles = ["marker.js"];
export const enabledSitePrefix = "enabled:";

export function siteConfiguration(pattern) {
  return {
    pattern,
    setting: enabledSitePrefix + pattern,
    permission: { origins: [pattern] },
    scriptId: "site:" + pattern,
  };
}

export async function registerMarker({ scriptId, pattern }) {
  const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] });
  if (!scripts.length) {
    await chrome.scripting.registerContentScripts([{
      id: scriptId,
      matches: [pattern],
      js: markerFiles,
      persistAcrossSessions: true,
    }]);
  }
}
