const site = document.querySelector("#site");
const siteButton = document.querySelector("#toggle-site");
const status = document.querySelector("#status");
const items = document.querySelector("#items");
const rowTemplate = document.querySelector("#item-row");
const listTemplate = document.querySelector("#list-row");
const manageLists = document.querySelector("#manage-lists");
const detectedLists = document.querySelector("#detected-lists");
const ignoredLists = document.querySelector("#ignored-lists");
const ignoredSection = document.querySelector("#ignored-lists-section");

const messages = {
  unsupported: "Open a web page to track its items.",
  disabled: "Enable to see the list items on this page.",
  loading: "Looking for lists…",
  disconnected: "Reload this page or reopen the side panel from the Extensions menu.",
  failed: "Could not apply the settings. Reload this page and try again.",
  permissionDenied: "Allow access to this site to enable the extension.",
  ready: "No lists detected on this page.",
};

const sections = [
  { id: "unread", read: false, empty: "No unread items" },
  { id: "read", read: true, empty: "No read items" },
].map((section) => ({
  ...section,
  list: document.getElementById(section.id),
  count: document.getElementById(section.id + "-count"),
}));

function emptyRow(message) {
  const row = document.createElement("li");
  row.className = "empty";
  row.textContent = message;
  return row;
}

function itemRow(entry, onToggle) {
  const row = rowTemplate.content.firstElementChild.cloneNode(true);
  const input = row.querySelector("input");
  input.checked = entry.read;
  input.dataset.item = entry.key;
  input.addEventListener("change", () => onToggle(entry.key, input.checked));
  row.querySelector("span").textContent = entry.title;
  return row;
}

function renderListControls(lists, { setListIgnored, reportList }) {
  manageLists.hidden = lists.length === 0;
  const active = [];
  const ignored = [];
  const focusedKey = document.activeElement?.dataset.list;
  let focusedButton;
  for (const list of lists) {
    const row = listTemplate.content.firstElementChild.cloneNode(true);
    const button = row.querySelector(".toggle-list");
    const action = list.ignored ? "Restore" : "Ignore";
    row.querySelector(".list-name").textContent = list.name + (list.count ? " (" + list.count + ")" : "");
    const examples = list.examples.map((title) => {
      const item = document.createElement("li");
      item.textContent = title;
      return item;
    });
    row.querySelector(".list-examples").append(...examples);
    const remaining = list.count - examples.length;
    const more = row.querySelector(".list-more");
    more.hidden = remaining <= 0;
    if (remaining > 0) more.textContent = "+" + remaining + " more";
    button.dataset.list = list.key;
    button.textContent = action;
    button.setAttribute("aria-label", action + " " + list.name);
    button.addEventListener("click", () => setListIgnored(list.key, !list.ignored));
    if (list.ignored) {
      const report = row.querySelector(".report-list");
      report.hidden = false;
      report.setAttribute("aria-label", "Report rule for " + list.name);
      report.addEventListener("click", () => reportList(list.key));
    }
    if (list.key === focusedKey) focusedButton = button;
    (list.ignored ? ignored : active).push(row);
  }
  detectedLists.replaceChildren(...(active.length ? active : [emptyRow("No active lists")]));
  ignoredLists.replaceChildren(...ignored);
  ignoredSection.hidden = ignored.length === 0;
  focusedButton?.focus({ preventScroll: true });
}

export function renderPanel({ currentSite, phase, entries = [], lists = [], error, changingSite }, actions) {
  site.textContent = currentSite?.hostname ?? "";
  siteButton.hidden = !currentSite;
  siteButton.disabled = changingSite;
  siteButton.textContent = currentSite?.enabled ? "Disable on this site" : "Enable on this site";

  const ready = phase === "ready" && entries.length > 0;
  items.hidden = !ready;
  const message = phase === "ready" && lists.length ? "All detected lists are ignored." : messages[phase];
  status.textContent = error ?? (ready ? "" : message);
  renderListControls(phase === "ready" ? lists : [], actions);
  if (!ready) return;

  const focusedKey = document.activeElement?.dataset.item;
  let focusedInput;
  for (const section of sections) {
    const group = entries.filter((entry) => entry.read === section.read);
    const rows = group.map((entry) => {
      const row = itemRow(entry, actions.setItemRead);
      if (!focusedInput && entry.key === focusedKey) focusedInput = row.querySelector("input");
      return row;
    });
    section.count.textContent = String(group.length);
    section.list.replaceChildren(...(rows.length ? rows : [emptyRow(section.empty)]));
  }
  focusedInput?.focus({ preventScroll: true });
}

export function onSiteToggle(handler) {
  siteButton.addEventListener("click", handler);
}
