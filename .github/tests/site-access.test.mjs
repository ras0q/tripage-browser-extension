import assert from "node:assert/strict";
import { test } from "node:test";

const a = "https://a.test:8443";
const b = "https://b.test";
const patternA = a + "/*";
const patternB = b + "/*";
const readKey = (origin) => "read:" + JSON.stringify([origin, "id", "/", "item"]);
const messages = [];
const unregistered = [];
const data = { [readKey(a)]: true, [readKey(b)]: true };
const emptyEvent = { addListener() {} };
let accessLevel;
let listener;
let revoke;
let clickAction;
const toolbarCalls = [];
let grants = [patternA, patternB, "https://*/*"];
let tabs = [{ id: 1, url: a }, { id: 2, url: b }];

globalThis.chrome = {
  runtime: {
    id: "tripage",
    onMessage: { addListener(fn) { listener = fn; } },
    onInstalled: emptyEvent,
    onStartup: emptyEvent,
    getURL: () => "data:application/json,%7B%7D",
  },
  action: { onClicked: { addListener(fn) { clickAction = fn; } } },
  sidePanel: { open: async (target) => { toolbarCalls.push(target); } },
  permissions: {
    getAll: async () => ({ origins: grants }),
    onAdded: emptyEvent,
    onRemoved: { addListener(fn) { revoke = fn; } },
    request: async (permission) => { toolbarCalls.push(permission); },
  },
  storage: {
    local: {
      setAccessLevel: async ({ accessLevel: value }) => { accessLevel = value; },
      get: async () => ({ ...data }),
      set: async (values) => { Object.assign(data, values); },
      remove: async (key) => { delete data[key]; },
    },
    onChanged: emptyEvent,
  },
  tabs: {
    query: async () => tabs,
    sendMessage: async (id, message) => { messages.push({ id, message }); },
  },
  scripting: {
    getRegisteredContentScripts: async () => [
      { id: "site:" + patternA, matches: [patternA] },
      { id: "site:" + patternB, matches: [patternB] },
    ],
    unregisterContentScripts: async ({ ids }) => { unregistered.push(...ids); },
  },
};
await import("../../background.js");
const { siteAccessPattern } = await import("../../site-scripts.js");

test("a toolbar click requests only the active tab's HTTP origin", () => {
  assert.equal(siteAccessPattern(" https://sub.example.com:8443/issues?q=x#open "), "https://sub.example.com:8443/*");
  assert.equal(siteAccessPattern("http://localhost/tasks"), "http://localhost/*");
  for (const invalid of ["chrome://extensions", "https://*/*", "https://*.example.com", "https://u:p@example.com"]) {
    assert.equal(siteAccessPattern(invalid), undefined);
  }
  clickAction({ url: "https://sub.example.com:8443/issues?q=x#open", windowId: 1 });
  clickAction({ url: "chrome://extensions", windowId: 2 });
  assert.deepEqual(toolbarCalls, [
    { origins: ["https://sub.example.com:8443/*"] }, { windowId: 1 }, { windowId: 2 },
  ]);
});

function send(origin, message, overrides = {}) {
  return new Promise((resolve) => {
    const sender = { id: "tripage", tab: {}, frameId: 0, url: origin + "/", origin, ...overrides };
    if (listener(message, sender, resolve) !== true) resolve(undefined);
  });
}

test("page data is private to the sender's exact origin", async () => {
  const reply = await send(a, { type: "get-page-data", origin: b });
  assert.equal(accessLevel, "TRUSTED_CONTEXTS");
  assert.deepEqual(reply.stored, { [readKey(a)]: true });
  assert.deepEqual((await send(b, { type: "get-page-data" })).stored, { [readKey(b)]: true });
  assert.equal(await send(a, { type: "get-page-data" }, { origin: b }), undefined);
  assert.equal(await send(a, { type: "get-page-data" }, { frameId: 1 }), undefined);
  assert.deepEqual(await send("https://a.test:9443", { type: "get-page-data" }), { enabled: false });
});

test("a page cannot delete data from another origin", async () => {
  const reply = await send(a, { type: "set-page-data", key: readKey(b), value: null });
  assert.match(reply.error, /outside this page's origin/);
  assert.equal(data[readKey(b)], true);
  assert.deepEqual(await send(a, { type: "set-page-data", key: readKey(a), value: true }), { enabled: true });
});

test("manually enabled lists are stored and read only within their origin", async () => {
  const key = "enabled-list:" + JSON.stringify([a, "/tasks"]) + ':[{"id":"tasks"}]';
  assert.deepEqual(await send(a, { type: "set-page-data", key, value: true }), { enabled: true });
  assert.equal((await send(a, { type: "get-page-data" })).stored[key], true);
  assert.equal((await send(b, { type: "get-page-data" })).stored[key], undefined);
});

test("permission removal stops the revoked page and preserves its saved state", async () => {
  grants = [patternB, "https://*/*"];
  tabs = [{ id: 1 }, { id: 2, url: b }];
  await revoke();
  assert.deepEqual(messages, [{ id: 1, message: { type: "page-access-changed" } }]);
  assert.deepEqual(unregistered, ["site:" + patternA]);
  assert.deepEqual(await send(a, { type: "get-page-data" }), { enabled: false });
  assert.deepEqual(await send(a, { type: "set-page-data", key: readKey(a), value: null }), { enabled: false });
  assert.equal(data[readKey(a)], true);
});
