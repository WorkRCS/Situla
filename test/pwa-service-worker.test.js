import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("service worker only caches the versioned static app shell", async () => {
  const source = await read("../public/sw.js");
  const listeners = new Map();
  const precached = [];
  const deleted = [];
  const backgroundWork = [];
  let skippedWaiting = false;
  let claimed = false;

  const cache = {
    addAll: async (paths) => precached.push(...paths),
    put: async () => {}
  };
  const caches = {
    open: async () => cache,
    keys: async () => ["situla-shell-v1", "situla-static-v1", "other-app-cache"],
    delete: async (name) => { deleted.push(name); return true; },
    match: async () => ({ fromCache: true })
  };
  const self = {
    location: { origin: "https://situla.test" },
    addEventListener: (name, handler) => listeners.set(name, handler),
    skipWaiting: async () => { skippedWaiting = true; },
    clients: { claim: async () => { claimed = true; } }
  };

  runInNewContext(source, {
    self,
    caches,
    URL,
    fetch: async () => ({
      ok: true,
      clone: () => ({}),
      body: "static"
    })
  });

  listeners.get("install")({
    waitUntil: (promise) => backgroundWork.push(promise)
  });
  await Promise.all(backgroundWork.splice(0));
  assert.deepEqual(precached, ["/manifest.webmanifest", "/icon.svg"]);
  assert.equal(skippedWaiting, true);

  listeners.get("activate")({
    waitUntil: (promise) => backgroundWork.push(promise)
  });
  await Promise.all(backgroundWork.splice(0));
  assert.deepEqual(deleted, ["situla-shell-v1", "situla-static-v1"]);
  assert.equal(claimed, true);

  const request = (path, options = {}) => ({
    url: "https://situla.test" + path,
    method: options.method || "GET",
    destination: options.destination || "",
    mode: options.mode || "same-origin",
    headers: { has: (name) => Boolean(options.headers?.includes(name)) }
  });
  const dispatchFetch = (req) => {
    let responseHandler;
    const waiters = [];
    listeners.get("fetch")({
      request: req,
      respondWith: (promise) => { responseHandler = promise; },
      waitUntil: (promise) => waiters.push(promise)
    });
    return { intercepted: Boolean(responseHandler), responseHandler, waiters };
  };

  for (const req of [
    request("/", { destination: "document", mode: "navigate" }),
    request("/new", { destination: "document", mode: "navigate" }),
    request("/_next/static/chunks/app.js", { destination: "script" }),
    request("/_next/data/build-id/index.json"),
    request("/api/movies"),
    request("/api/auth/me", { method: "POST" })
  ]) {
    assert.equal(dispatchFetch(req).intercepted, false, req.url + " must bypass the service worker cache");
  }

  const manifest = dispatchFetch(request("/manifest.webmanifest"));
  assert.equal(manifest.intercepted, true);
  await manifest.responseHandler;
  await Promise.all(manifest.waiters);
});
