export const trustedStorage = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

function scopedPrefixes(origin) {
  const prefix = "[" + JSON.stringify(origin) + ",";
  return ["read:", "ignored-list:", "enabled-list:"].map((namespace) => namespace + prefix);
}

export function belongsToPage(key, origin) {
  return typeof key === "string" && scopedPrefixes(origin).some((prefix) => key.startsWith(prefix));
}

export async function loadPageData(origin) {
  await trustedStorage;
  const stored = await chrome.storage.local.get(null);
  return Object.fromEntries(Object.entries(stored).filter(([key]) => belongsToPage(key, origin)));
}

export async function savePageData(origin, { key, value }) {
  await trustedStorage;
  if (!belongsToPage(key, origin)) throw new Error("Storage key is outside this page's origin.");
  if (value === null) {
    await chrome.storage.local.remove(key);
    return;
  }

  if (!key.startsWith("ignored-list:")) {
    if (value !== true) throw new Error("Invalid page status.");
    await chrome.storage.local.set({ [key]: true });
    return;
  }

  const { name, examples, count, selector } = value ?? {};
  if (typeof name !== "string" || !Array.isArray(examples) || examples.length > 3
      || !examples.every((example) => typeof example === "string")
      || !Number.isSafeInteger(count) || count < examples.length || typeof selector !== "string") {
    throw new Error("Invalid ignored list.");
  }
  await chrome.storage.local.set({ [key]: { name, examples, count, selector } });
}
