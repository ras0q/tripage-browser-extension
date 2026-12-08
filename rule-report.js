const dialog = document.querySelector("#rule-report");
const form = document.querySelector("#rule-report-form");
const host = document.querySelector("#rule-report-host");
const selector = document.querySelector("#rule-selector");
const exampleUrl = document.querySelector("#rule-example-url");
const status = document.querySelector("#rule-match-status");
const submit = document.querySelector("#open-rule-issue");
const issuesUrl = "https://github.com/ras0q/tripage-browser-extension/issues/new";

let report;
let requestId = 0;

function inspect(value) {
  submit.disabled = true;
  status.textContent = "Checking the selector…";
  report.port.postMessage({
    type: "inspect-list-selector",
    key: report.key,
    requestId: ++requestId,
    selector: value,
  });
}

export function openRuleReport(details) {
  report = details;
  host.textContent = details.hostname;
  form.reset();
  dialog.showModal();
  inspect();
}

export function closeRuleReport() {
  report = undefined;
  if (dialog.open) dialog.close();
}

export function receiveSelectorResult(result) {
  if (!report || result.requestId !== requestId || result.key !== report.key) return;
  if (!selector.value && result.selector) selector.value = result.selector;
  if (result.error) {
    status.textContent = result.error;
    return;
  }

  const affected = {
    true: "Includes the ignored list.",
    false: "Does not include the ignored list.",
    null: "The ignored list is no longer on this page.",
  };
  const count = result.count + (result.count === 1 ? " match. " : " matches. ");
  status.textContent = count + affected[result.coversList];
  submit.disabled = result.coversList === false;
}

function issueDraft(hostname, css, example) {
  const body = [
    "### Host\n\n" + hostname,
    "### Suggested CSS selector\n\n" + css.split(/\r?\n/).map((line) => "    " + line).join("\n"),
    "### Public example URL\n\n" + example,
    "### What should be excluded?\n\n",
    "### What should still be detected?\n\n",
  ].join("\n\n");
  const url = new URL(issuesUrl);
  url.search = new URLSearchParams({ title: "Site rule request: " + hostname, body });
  return url.href;
}

selector.addEventListener("input", () => inspect(selector.value.trim()));
document.querySelector("#cancel-rule-report").addEventListener("click", closeRuleReport);
dialog.addEventListener("cancel", closeRuleReport);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!report || submit.disabled) return;

  const url = issueDraft(report.hostname, selector.value.trim(), exampleUrl.value.trim());
  submit.disabled = true;
  try {
    await chrome.tabs.create({ url });
    closeRuleReport();
  } catch (error) {
    console.error(error);
    submit.disabled = false;
    status.textContent = "Could not open the GitHub draft.";
  }
});
