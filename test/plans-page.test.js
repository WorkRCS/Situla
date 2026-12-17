import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Plans route explains one universal access policy without membership tiers", async () => {
  const page = await read("../app/plans/plans-page.jsx");
  const route = await read("../app/plans/page.jsx");
  const footer = await read("../app/components/site-footer.jsx");
  assert.match(route, /PlansPage/);
  assert.ok(page.includes("One experience. No tiers."));
  assert.ok(page.includes("Full access"));
  assert.ok(page.includes("Unlimited movie, TV and Anime playback"));
  assert.ok(page.includes("No watch quotas or cooldown timers"));
  assert.ok(page.includes("Kids Mode"));
  assert.ok(page.includes("Works on desktop, tablet and mobile"));
  assert.doesNotMatch(page, /Premium|Free plan|Guest plan|billing period|checkout/i);
  assert.ok(footer.includes('<Link href="/plans">Plans</Link>'));
});

test("Universal access and Kids Mode are directly reachable from the Plans page", async () => {
  const page = await read("../app/plans/plans-page.jsx");
  assert.ok(page.includes('href="/new"'));
  assert.ok(page.includes('href="/new/settings"'));
  assert.ok(page.includes("<SiteFooter />"));
  assert.ok(page.includes('aria-label="Included Situla access"'));
});

test("Plans page remains responsive from desktop to phone layouts", async () => {
  const css = await read("../app/globals.css");
  assert.ok(css.includes(".plans-cards { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)"));
  assert.ok(css.includes("@media (max-width:980px)"));
  assert.ok(css.includes("@media (max-width:680px)"));
  assert.ok(css.includes("@media (max-width:380px)"));
  assert.ok(css.includes(".plans-page > .site-footer"));
});

test("The Plans page does not contain stale membership pricing or payment promises", async () => {
  const [page, profile, readme] = await Promise.all([
    read("../app/plans/plans-page.jsx"),
    read("../app/components/account-pages.jsx"),
    read("../README.md")
  ]);
  assert.doesNotMatch(page + profile, /PREMIUM_BILLING|membership-preview|Premium verified|watch allowance per cycle/i);
  assert.ok(readme.includes("All visitors and registered accounts use the same playback policy."));
});
