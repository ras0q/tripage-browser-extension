(() => {
  if (globalThis.__listReadMarkerPanel) return;
  globalThis.__listReadMarkerPanel = true;

  const itemIdAttributes = ["data-item-id", "data-id"];
  const rowSelectors = ["ul > li", "ol > li", "[role=list] > [role=listitem]", "tbody > tr", "[role=row]"];
  const selectors = {
    row: rowSelectors.join(", "),
    tableHeader: "[role=columnheader], th[scope=col]",
    rowHeader: "th[scope=row], [role=rowheader]",
    ignored: [
      "nav", "body > header", "body > footer", "[role=banner]", "[role=contentinfo]",
      "[role=navigation]", "[role=menu]", "[role=menubar]", "[role=tablist]", "[role=toolbar]",
      "[aria-hidden=true]", "[hidden]", "[inert]", "[contenteditable=true]",
    ].join(", "),
    link: "a[href]",
    heading: "h1, h2, h3, h4, h5, h6, [role=heading]",
    card: "div, article, section",
    control: [
      "button", "input", "select", "textarea", "summary", "[role=button]", "[role=tab]",
      "[role=menuitem]", "[role=menuitemcheckbox]", "[role=menuitemradio]", "[role=radio]",
    ].join(", "),
    itemId: itemIdAttributes.map((name) => `[${name}]`).join(", "),
  };
  const cardRules = { minSiblings: 2, maxSiblings: 150, maxAncestorDepth: 4 };
  const siblingLinksRule = "Sibling links with distinct item IDs or URLs";
  const repeatedCardRule = "Sibling cards matched by tag and class, with distinct item IDs or URLs";
  const normalizeText = (text) => text.replace(/\s+/g, " ").trim();
  const dataId = (row) => itemIdAttributes.map((name) => row.getAttribute(name)).find(Boolean);
  let ignoredSelector = selectors.ignored;

  function setIgnoredSelectors(ignore) {
    const next = [selectors.ignored, ...ignore].join(", ");
    if (next === ignoredSelector) return;
    for (const selector of ignore) {
      // Parse each rule independently so a malformed selector is identified in the console.
      try {
        document.documentElement.matches(selector);
      } catch (error) {
        throw new Error("Invalid packaged selector: " + selector, { cause: error });
      }
    }
    ignoredSelector = next;
  }

  function itemUrl(link, page, allowCurrent = false) {
    let url;
    try {
      url = new URL(link.href, page);
    } catch {
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    if (!isHashRoute(url)) url.hash = "";
    if (allowCurrent || url.href !== page.href.split("#")[0]) return url;
  }

  const linkPreferences = [
    ({ url }) => /\/-\/merge_requests\/\d+\/?$/.test(url.pathname),
    ({ element }) => element.closest(selectors.heading),
    ({ element }) => element.textContent.trim(),
  ];

  function primaryLink(row, page, allowCurrent = false) {
    const links = row.matches(selectors.link) ? [row] : [...row.querySelectorAll(selectors.link)].filter(
      (link) => !link.closest(ignoredSelector) && !link.getAttribute("href").startsWith("#"),
    );
    const candidates = links
      .map((element) => ({ element, url: itemUrl(element, page, allowCurrent) }))
      .filter(({ url }) => url);
    for (const prefer of linkPreferences) {
      const candidate = candidates.find(prefer);
      if (candidate) return candidate;
    }
  }

  function rowPermalink(row, page) {
    if (!row.id || document.getElementById(row.id) !== row) return;
    const target = new URL(page);
    target.hash = row.id;
    const element = [...row.querySelectorAll(selectors.link)].find((link) =>
      !link.closest(ignoredSelector) && link.origin === page.origin && link.pathname === page.pathname
      && link.search === page.search && (link.hash === target.hash || link.hash === "#" + encodeURIComponent(row.id)),
    );
    if (element) return { element, url: new URL(element.href) };
  }

  function isVisibleRow(row) {
    return !row.closest(ignoredSelector)
      && row.getClientRects().length > 0
      && getComputedStyle(row).visibility === "visible";
  }

  function isControlRow(row) {
    if (row.closest(selectors.control)) return true;
    if (!row.querySelector(selectors.control)) return false;

    // A checkbox or action inside a real item should not exclude the item.
    const copy = row.cloneNode(true);
    for (const control of copy.querySelectorAll(selectors.control + ", [aria-hidden=true], [hidden]")) {
      control.remove();
    }
    return !normalizeText(copy.textContent) && !copy.querySelector(selectors.link + "[aria-label]");
  }

  function listContainer(row) {
    return row.matches("li, [role=listitem]")
      ? row.parentElement
      : row.closest("tbody, table, [role=rowgroup], [role=grid], [role=table]") ?? row.parentElement;
  }

  function semanticRows() {
    return [...document.querySelectorAll(selectors.row)].filter((row) =>
      isVisibleRow(row) && !row.closest("thead") && !row.querySelector(selectors.tableHeader),
    ).map((row) => [row, {
      container: listContainer(row),
      rule: rowSelectors.find((selector) => row.matches(selector)),
    }]);
  }

  function cardCandidates(page) {
    const groups = new Map();
    function addCandidate(card) {
      const parent = card.parentElement;
      const siblingCount = parent?.children.length ?? 0;
      if (siblingCount < cardRules.minSiblings || siblingCount > cardRules.maxSiblings) return;
      if (!groups.has(parent)) groups.set(parent, new Set());
      groups.get(parent).add(card);
    }

    for (const card of document.querySelectorAll(selectors.itemId)) {
      if (card.matches(selectors.card) && !card.closest(selectors.row) && !card.closest(ignoredSelector)) {
        addCandidate(card);
      }
    }
    for (const link of document.querySelectorAll(selectors.link)) {
      if (link.closest(selectors.row) || link.closest(ignoredSelector) || !itemUrl(link, page)) continue;
      addCandidate(link);
      let ancestor = link.parentElement;
      for (let depth = 0; ancestor?.parentElement && depth < cardRules.maxAncestorDepth; depth++) {
        if (ancestor.matches(selectors.card) && ancestor.classList.length) addCandidate(ancestor);
        ancestor = ancestor.parentElement;
      }
    }
    return groups;
  }

  function matchesCardShape(card, sibling) {
    return sibling.tagName === card.tagName && (
      card.matches(selectors.link) || [...card.classList].some((name) => sibling.classList.contains(name))
    );
  }

  function repeatedCards(page) {
    const rows = [];
    for (const [parent, candidates] of cardCandidates(page)) {
      const siblings = [...parent.children].filter((sibling) => !sibling.closest(ignoredSelector));
      for (const card of candidates) {
        const group = siblings.filter((sibling) => matchesCardShape(card, sibling));
        if (group.length < cardRules.minSiblings || !group.every((sibling) => candidates.has(sibling))) continue;
        if (!group.every((sibling) => isVisibleRow(sibling)
            && ![...sibling.querySelectorAll(selectors.row)].some((row) => !row.closest(ignoredSelector)))) continue;

        // Distinct identities keep repeated layout blocks from being treated as items.
        const identities = group.map((sibling) => {
          const id = dataId(sibling);
          return id ? "id:" + id : (rowPermalink(sibling, page) ?? primaryLink(sibling, page))?.url.href;
        });
        if (identities.every(Boolean) && new Set(identities).size === group.length) {
          const rule = card.matches(selectors.link) ? siblingLinksRule : repeatedCardRule;
          rows.push(...group.map((row) => [row, { container: parent, rule }]));
          break;
        }
      }
    }
    return rows;
  }

  function innermostRows(rows) {
    const containers = new Set();
    for (const row of rows) {
      for (let parent = row.parentElement; parent; parent = parent.parentElement) {
        if (rows.has(parent)) containers.add(parent);
      }
    }
    return [...rows].filter((row) => !containers.has(row)).sort((first, second) =>
      first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
  }

  function isHashRoute(url) {
    return /^#!?\//.test(url.hash);
  }

  function identifyRow(row, link) {
    const itemId = dataId(row);
    if (itemId) return { kind: "id", value: itemId };
    if (link) return { kind: "url", value: link.url.href };
    if (row.id) return { kind: "id", value: row.id };

    const text = normalizeText(row.textContent);
    if (text) return { kind: "text", value: text };
  }

  const readKeyPrefix = "read:";
  function readKey(page, { kind, value }) {
    // Keep the persisted tuple format so an extension reload preserves existing markers.
    const scope = page.pathname + (isHashRoute(page) ? page.hash : page.search);
    const components = kind === "url"
      ? [page.origin, kind, value]
      : [page.origin, kind, scope, value];
    return readKeyPrefix + JSON.stringify(components);
  }

  function permalinkLabel(row, permalink) {
    const excerpt = [...row.querySelectorAll("[itemprop=text], p, blockquote, pre")]
      .find((element) => !element.closest(ignoredSelector) && normalizeText(element.textContent));
    if (!excerpt || !permalink.querySelector("time[datetime]")) return excerpt?.textContent;

    const author = [...row.querySelectorAll(selectors.link)].find((link) =>
      (link.compareDocumentPosition(permalink) & Node.DOCUMENT_POSITION_FOLLOWING)
      && !excerpt.contains(link) && !link.closest(ignoredSelector)
      && !link.getAttribute("href").startsWith("#") && normalizeText(link.textContent),
    );
    return author ? `${normalizeText(author.textContent)} · ${normalizeText(excerpt.textContent)}` : excerpt.textContent;
  }

  function describeRow(row, page) {
    const permalink = rowPermalink(row, page);
    const link = permalink ?? primaryLink(row, page);
    const identity = identifyRow(row, link);
    if (!identity) return;

    const header = [...row.children].find((element) => element.matches(selectors.rowHeader));
    const labelLink = header ? primaryLink(header, page, true) : link;
    const linkLabel = labelLink?.element.textContent.trim() || labelLink?.element.getAttribute("aria-label");
    const label = header
      ? linkLabel || header.getAttribute("aria-label") || header.innerText || header.textContent
      : permalink ? permalinkLabel(row, permalink.element) : linkLabel;
    const title = normalizeText(
      normalizeText(label ?? "") || row.getAttribute("aria-label") || row.innerText || row.textContent,
    );
    if (!title) return;
    return {
      row,
      kind: identity.kind,
      key: readKey(page, identity),
      title: title.slice(0, 300),
      link,
      permalink: Boolean(permalink),
    };
  }

  const navigationParameters = new Set(["filter", "page", "q", "query", "search", "sort", "view"]);
  const navigationState = "[aria-current]:not([aria-current=false], [aria-current='']), [aria-controls], [rel~=next], [rel~=prev]";
  function isNavigationList(items, page) {
    if (items.length < 2 || items.some(({ row, permalink }) => permalink || dataId(row))) return false;
    const links = items.map(({ link, row }) => link ?? primaryLink(row, page, true));
    if (!links.every((link) => link && !link.element.closest(selectors.heading))) return false;
    const linkOnly = items.every(({ row }, index) =>
      normalizeText(row.textContent) === normalizeText(links[index].element.textContent),
    );
    if (linkOnly && items.some(({ row }, index) => row.matches(navigationState)
        || links[index].element.matches(navigationState))) return true;
    if (!links.every(({ url }) =>
      url.origin === page.origin && url.pathname === page.pathname,
    )) return false;
    const queryNames = links.flatMap(({ url }) => [...url.searchParams.keys()]);
    return queryNames.length > 0 && queryNames.every((name) => navigationParameters.has(name));
  }

  function listQualification(items) {
    if (items.every(({ row }) => dataId(row))) return { automatic: true, reason: "Explicit item IDs" };
    if (items.every(({ permalink }) => permalink)) return { automatic: true, reason: "Item permalinks" };
    if (items.every(({ row }) => row.querySelector("input[type=checkbox], [role=checkbox]"))) {
      return { automatic: true, reason: "Task checkboxes" };
    }
    if (items.every(({ row }) => row.querySelector(selectors.rowHeader))) {
      return { automatic: true, reason: "Table row headers" };
    }
    if (items.every(({ kind, row, link, rule }) => kind === "url" && (
      row.contains(link.element.closest(selectors.heading)) || row.querySelector(`${selectors.heading}, p, [datetime]`)
      || rule === repeatedCardRule
    ))) return { automatic: true, reason: "Item links with headings, details, or repeated card structure" };
    if (items.every(({ rule }) => rule === siblingLinksRule)) {
      return { automatic: false, reason: "Only sibling links" };
    }
    return { automatic: false, reason: "List structure without enough evidence of trackable items" };
  }

  function detectedItems(page) {
    const candidates = new Map([...repeatedCards(page), ...semanticRows()]);
    const rows = innermostRows(new Set([...candidates.keys()].filter((row) => !isControlRow(row))));
    const groups = new Map();
    for (const row of rows) {
      const item = describeRow(row, page);
      if (!item) continue;
      const { container, rule } = candidates.get(row);
      if (!groups.has(container)) groups.set(container, []);
      groups.get(container).push({ ...item, rule });
    }
    const lists = [...groups].filter(([, items]) => !isNavigationList(items, page));
    const keyCounts = new Map();
    for (const [, items] of lists) {
      for (const { key } of items) keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
    }
    return lists.map(([container, items]) => ({
      container,
      items: items.filter(({ kind, key }) => kind === "url" || keyCounts.get(key) === 1),
    })).filter(({ items }) => items.length > 0);
  }

  const ignorePrefix = "ignored-list:";
  const enabledListPrefix = "enabled-list:";
  const enabledListKey = (key) => enabledListPrefix + key.slice(ignorePrefix.length);
  function pageListPrefix(page) {
    const route = page.pathname + (isHashRoute(page) ? page.hash.split("?")[0] : "");
    return ignorePrefix + JSON.stringify([page.origin, route]) + ":";
  }

  function listLabel(element) {
    const label = element.getAttribute("aria-label");
    if (label) return normalizeText(label);
    const references = element.getAttribute("aria-labelledby")?.trim().split(/\s+/) ?? [];
    return normalizeText(references.map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
  }

  function listLocator(container) {
    const path = [];
    for (let element = container; element && element !== document.body; element = element.parentElement) {
      if (element.id && document.getElementById(element.id) === element) {
        path.unshift({ id: element.id });
        break;
      }
      const { localName } = element;
      const role = element.getAttribute("role") ?? "";
      const similar = [...(element.parentElement?.children ?? [])].filter((sibling) =>
        sibling.localName === localName && (sibling.getAttribute("role") ?? "") === role,
      );
      path.unshift({ tag: localName, role, position: similar.indexOf(element) });
    }
    return path;
  }

  const selectorAttributes = ["data-testid", "data-test", "data-qa", "data-component", "id"];

  function namedSelectors(element) {
    if (!element) return [];
    return selectorAttributes.flatMap((attribute) => {
      const value = element.getAttribute(attribute);
      if (!value || !/^[a-z][a-z0-9_-]{1,79}$/i.test(value) || /^react[-_]|\d{4,}/i.test(value)) return [];
      return attribute === "id"
        ? ["#" + CSS.escape(value)]
        : [element.localName + `[${attribute}="${CSS.escape(value)}"]`];
    });
  }

  function suggestedSelector(container) {
    if (!container?.isConnected || container === document.body || container === document.documentElement) return "";
    const named = namedSelectors(container);
    const scoped = namedSelectors(container.parentElement).flatMap((parent) =>
      [...named, CSS.escape(container.localName)].map((child) => parent + " > " + child),
    );
    return [...named, ...scoped].find((selector) => {
      const matches = document.querySelectorAll(selector);
      return matches.length === 1 && matches[0] === container;
    }) ?? "";
  }

  const readClass = "list-read-marker-reviewed";
  const stylesheet = new CSSStyleSheet();
  stylesheet.replaceSync(`.${readClass} { filter: grayscale(1) opacity(.62) !important; }`);
  let dimmed = new Set(document.querySelectorAll("." + readClass));

  function updateDimming(rows) {
    const next = new Set(rows);
    for (const row of dimmed) {
      if (!next.has(row)) row.classList.remove(readClass);
    }
    for (const row of next) {
      if (!row.classList.contains(readClass)) row.classList.add(readClass);
    }
    dimmed = next;
  }

  const readKeys = new Set();
  const ignoredLists = new Map();
  const enabledLists = new Set();
  const ports = new Set();
  let panelState = { entries: [], lists: [] };
  let listContainers = new Map();
  let lastSnapshot;
  let enabled = false;
  let scanTimer;
  const listPreviewLimit = 3;

  function sendItems(port, error) {
    port.postMessage({ type: "items", ...panelState, ...(error && { error }) });
  }

  function publish(nextState) {
    const snapshot = JSON.stringify(nextState);
    if (snapshot === lastSnapshot) return;
    panelState = nextState;
    lastSnapshot = snapshot;
    for (const port of ports) sendItems(port);
  }

  function scan() {
    scanTimer = undefined;
    const page = new URL(location.href);
    const prefix = pageListPrefix(page);
    const detectedLists = detectedItems(page).map(({ container, items }, index) => {
      const locator = listLocator(container);
      const key = prefix + JSON.stringify(locator);
      const name = listLabel(container) || "List " + (index + 1);
      const examples = items.slice(0, listPreviewLimit).map(({ title }) => title);
      const { automatic, reason } = listQualification(items);
      const status = ignoredLists.has(key) ? "ignored"
        : automatic || enabledLists.has(enabledListKey(key)) ? "active" : "candidate";
      const rules = new Map();
      const identities = { id: 0, url: 0, text: 0 };
      for (const { rule, kind } of items) {
        rules.set(rule, (rules.get(rule) ?? 0) + 1);
        identities[kind]++;
      }
      const detection = {
        container: { tag: container.localName, role: container.getAttribute("role"), locator },
        rules: Object.fromEntries(rules),
        identities,
        automatic,
        reason,
      };
      const list = { key, name, examples, count: items.length, status, detection };
      return { container, items, list };
    });
    listContainers = new Map(detectedLists.map(({ container, list }) => [list.key, container]));
    const lists = detectedLists.map(({ list }) => list);
    const present = new Set(lists.map(({ key }) => key));
    for (const [key, label] of ignoredLists) {
      if (!key.startsWith(prefix) || present.has(key)) continue;
      // Older ignored-list records stored a single example.
      const examples = label.examples ?? (label.example ? [label.example] : []);
      lists.push({ key, name: label.name, examples, count: label.count ?? 0, status: "ignored" });
    }
    const items = detectedLists.filter(({ list }) => list.status === "active").flatMap(({ items }) =>
      items.map((item) => ({ ...item, read: readKeys.has(item.key) })),
    );
    updateDimming(items.filter((item) => item.read).map((item) => item.row));
    publish({ entries: items.map(({ key, title, read }) => ({ key, title, read })), lists });
  }

  function scheduleScan() {
    if (enabled && scanTimer === undefined) scanTimer = setTimeout(scan, 100);
  }

  const observer = new MutationObserver(scheduleScan);
  const observerOptions = {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "href", "id", ...itemIdAttributes, "role", "hidden", "inert", "class", "style",
      "aria-label", "aria-labelledby", "aria-hidden", "aria-current", "aria-controls", "rel", "datetime", "type", "scope", "itemprop",
    ],
  };

  function setEnabled(value) {
    if (enabled === value && lastSnapshot !== undefined) return;
    enabled = value;
    if (enabled) {
      if (!document.adoptedStyleSheets.includes(stylesheet)) document.adoptedStyleSheets.push(stylesheet);
      // Site rules can match attributes outside the common observer filter.
      const options = ignoredSelector === selectors.ignored
        ? observerOptions
        : { ...observerOptions, attributeFilter: undefined };
      observer.observe(document.documentElement, options);
      scheduleScan();
      return;
    }

    observer.disconnect();
    listContainers.clear();
    clearTimeout(scanTimer);
    scanTimer = undefined;
    updateDimming([]);
    const index = document.adoptedStyleSheets.indexOf(stylesheet);
    if (index !== -1) document.adoptedStyleSheets.splice(index, 1);
    publish({ entries: [], lists: [] });
  }

  async function saveReadStatus(port, message) {
    if (typeof message.read !== "boolean") return;
    const { key, read } = message;
    if (!enabled || !panelState.entries.some((entry) => entry.key === key)) {
      sendItems(port);
      return;
    }
    try {
      await writePageData(key, read ? true : null);
    } catch (error) {
      console.error(error);
      if (ports.has(port)) sendItems(port, "Could not save the read status.");
    }
  }

  async function saveListStatus(port, message) {
    const list = panelState.lists.find(({ key }) => key === message.key);
    if (!enabled || !list || list.status !== message.status) return;
    const { key, name, examples, count, status } = list;
    try {
      if (status === "candidate") {
        await writePageData(enabledListKey(key), true);
      } else if (status === "active") {
        const selector = suggestedSelector(listContainers.get(key));
        await writePageData(key, { name, examples, count, selector });
      } else {
        await writePageData(key, null);
      }
    } catch (error) {
      console.error(error);
      if (ports.has(port)) sendItems(port, "Could not update this list.");
    }
  }

  function inspectListSelector(port, { key, requestId, selector }) {
    const reply = (result) => port.postMessage({ type: "list-selector-result", key, requestId, ...result });
    const saved = ignoredLists.get(key);
    if (!enabled || !saved || !panelState.lists.some((list) => list.key === key)) {
      reply({ error: "This list is no longer ignored on this page." });
      return;
    }

    const container = listContainers.get(key);
    const present = Boolean(container?.isConnected);
    const candidate = selector ?? (suggestedSelector(container) || saved.selector || "");
    if (!candidate) {
      reply({ selector: "", error: "Enter a CSS selector for the ignored list." });
      return;
    }

    try {
      const matches = [...document.querySelectorAll(candidate)];
      reply({
        selector: candidate,
        count: matches.length,
        coversList: present ? matches.some((element) => element.contains(container)) : null,
      });
    } catch (error) {
      if (error.name !== "SyntaxError") throw error;
      reply({ selector: candidate, error: "Enter a valid CSS selector." });
    }
  }

  function connectPanel(port) {
    if (port.name !== "list-read-panel" || port.sender?.id !== chrome.runtime.id) return;
    ports.add(port);
    port.onDisconnect.addListener(() => ports.delete(port));
    port.onMessage.addListener((message) => {
      switch (message?.type) {
        case "change-list-status":
          void saveListStatus(port, message);
          break;
        case "inspect-list-selector":
          inspectListSelector(port, message);
          break;
        case "set-read":
          void saveReadStatus(port, message);
          break;
      }
    });
    if (lastSnapshot !== undefined) sendItems(port);
  }

  async function writePageData(key, value) {
    const result = await chrome.runtime.sendMessage({ type: "set-page-data", key, value });
    if (result.error) throw new Error(result.error);
    if (!result.enabled) setEnabled(false);
  }

  let refreshVersion = 0;
  function resetAccess() {
    setEnabled(false);
    readKeys.clear();
    ignoredLists.clear();
    enabledLists.clear();
    void refreshPageData();
  }

  async function refreshPageData() {
    const version = ++refreshVersion;
    try {
      const result = await chrome.runtime.sendMessage({ type: "get-page-data" });
      if (version !== refreshVersion) return;
      if (result.error) throw new Error(result.error);
      readKeys.clear();
      ignoredLists.clear();
      enabledLists.clear();
      if (!result.enabled) {
        setEnabled(false);
        return;
      }
      setIgnoredSelectors(result.ignore);
      for (const [key, value] of Object.entries(result.stored)) {
        if (value === true && key.startsWith(readKeyPrefix)) readKeys.add(key);
        if (key.startsWith(ignorePrefix)) ignoredLists.set(key, value);
        if (value === true && key.startsWith(enabledListPrefix)) enabledLists.add(key);
      }
      setEnabled(true);
      scheduleScan();
    } catch (error) {
      if (version !== refreshVersion) return;
      setEnabled(false);
      for (const port of ports) sendItems(port, "Could not load saved status or site rules. Reload this page.");
      console.error(error);
    }
  }

  chrome.runtime.onConnect.addListener(connectPanel);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (message?.type === "page-access-changed") {
      // Pause before checking permission because Chrome may leave injected scripts running.
      reply(true);
      resetAccess();
      return;
    } else if (message?.type !== "page-data-changed") {
      return;
    }
    reply(true);
    void refreshPageData();
  });
  window.addEventListener("hashchange", scheduleScan);
  window.addEventListener("popstate", scheduleScan);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) resetAccess();
  });
  void refreshPageData();
})();
