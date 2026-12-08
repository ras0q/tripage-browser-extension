const site = document.querySelector("#site");
const siteButton = document.querySelector("#toggle-site");
const status = document.querySelector("#status");
const items = document.querySelector("#items");
const rowTemplate = document.querySelector("#item-row");
const listTemplate = document.querySelector("#list-row");
const manageLists = document.querySelector("#manage-lists");
const diagnosticStatus = document.querySelector("#diagnostic-status");
const detectedLists = document.querySelector("#detected-lists");
const candidateLists = document.querySelector("#candidate-lists");
const candidateSection = document.querySelector("#candidate-lists-section");
const ignoredLists = document.querySelector("#ignored-lists");
const ignoredSection = document.querySelector("#ignored-lists-section");

const messages = {
  unsupported: "Open a web page to track its items.",
  needsAccess: "Click TriPage in the Chrome toolbar to request access to this site.",
  loading: "Looking for lists…",
  disconnected: "Reload this page or reopen the side panel from the Extensions menu.",
  failed: "Could not apply the settings. Reload this page and try again.",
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

async function copyListDiagnostics({ count, status, detection }) {
  diagnosticStatus.textContent = "";
  try {
    await navigator.clipboard.writeText(JSON.stringify({ count, status, ...detection }, null, 2));
    diagnosticStatus.textContent = "List diagnostics copied.";
  } catch (error) {
    console.error(error);
    diagnosticStatus.textContent = "Could not copy list diagnostics. Try again.";
  }
}

const listActions = { active: "Ignore", candidate: "Enable", ignored: "Restore" };

function renderListControls(lists, { changeListStatus, reportList }) {
  manageLists.hidden = lists.length === 0;
  const rows = { active: [], candidate: [], ignored: [] };
  const focused = document.activeElement;
  let focusedButton;
  for (const list of lists) {
    const row = listTemplate.content.firstElementChild.cloneNode(true);
    const button = row.querySelector(".toggle-list");
    const action = listActions[list.status];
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
    button.addEventListener("click", () => changeListStatus(list.key, list.status));
    const copy = row.querySelector(".copy-list-diagnostics");
    if (list.detection) {
      copy.hidden = false;
      copy.dataset.list = list.key;
      copy.setAttribute("aria-label", "Copy diagnostics for " + list.name);
      copy.addEventListener("click", () => copyListDiagnostics(list));
    }
    if (list.status === "ignored") {
      const report = row.querySelector(".report-list");
      report.hidden = false;
      report.setAttribute("aria-label", "Report rule for " + list.name);
      report.addEventListener("click", () => reportList(list.key));
    }
    if (list.key === focused?.dataset.list) {
      focusedButton = focused.classList.contains("copy-list-diagnostics") && !copy.hidden ? copy : button;
    }
    rows[list.status].push(row);
  }
  detectedLists.replaceChildren(...(rows.active.length ? rows.active : [emptyRow("No active lists")]));
  candidateLists.replaceChildren(...rows.candidate);
  candidateSection.hidden = rows.candidate.length === 0;
  ignoredLists.replaceChildren(...rows.ignored);
  ignoredSection.hidden = rows.ignored.length === 0;
  focusedButton?.focus({ preventScroll: true });
}

export function renderPanel({ currentSite, phase, entries = [], lists = [], error, changingSite }, actions) {
  site.textContent = currentSite?.hostname ?? "";
  siteButton.hidden = !currentSite;
  siteButton.disabled = changingSite;
  siteButton.textContent = "Disable on this site";

  const ready = phase === "ready" && entries.length > 0;
  items.hidden = !ready;
  const message = phase === "ready" && lists.some(({ status }) => status === "candidate")
    ? "Enable a suggested list in Manage lists."
    : phase === "ready" && lists.length ? "All detected lists are ignored." : messages[phase];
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
