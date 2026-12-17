import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Admin access icon is imported before it is rendered", async () => {
  const shell = await read("../app/components/situla-app.jsx");
  const iconImport = shell.match(/import \{[^}]*\} from "lucide-react"/);
  assert.ok(iconImport?.[0].includes("ShieldCheck"));
  assert.match(shell, /<ShieldCheck size=\{16\} \/>/);
});

test("Login keeps email and Google sign-in with password visibility controls", async () => {
  const [route, pages] = await Promise.all([
    read("../app/login/page.jsx"),
    read("../app/components/account-pages.jsx")
  ]);
  assert.match(route, /LoginPage/);
  assert.ok(pages.includes("Continue with email"));
  assert.ok(pages.includes("Continue with Google"));
  const login = pages.slice(pages.indexOf("export function LoginPage"));
  assert.ok(login.includes("Email address"));
  assert.ok(login.includes("Password"));
  assert.ok(login.includes("/api/auth/email"));
  assert.ok(login.includes("/api/auth/google"));
  assert.match(login, /type=\{showPassword \? "text" : "password"\}/);
});

test("Profile communicates unlimited access and removes membership and upgrade UI", async () => {
  const [route, pages] = await Promise.all([
    read("../app/profile/page.jsx"),
    read("../app/components/account-pages.jsx")
  ]);
  assert.match(route, /ProfilePage/);
  const profile = pages.slice(pages.indexOf("export function ProfilePage"));
  assert.ok(profile.includes("FULL ACCESS"));
  assert.ok(profile.includes("Unlimited"));
  assert.ok(profile.includes("No plan or subscription required"));
  assert.ok(profile.includes("No watch quota"));
  assert.ok(profile.includes("No cooldown timers"));
  assert.ok(profile.includes("Kids Mode"));
  assert.ok(profile.includes("/api/auth/me"));
  assert.ok(profile.includes("/api/auth/logout"));
  assert.doesNotMatch(profile, /planId|membership|Premium|Free plan|upgradeModal/i);
  assert.doesNotMatch(pages, /PremiumUpgradeModal|PREMIUM_BILLING|membership-preview/);
});

test("The old app shell no longer advertises paid access or a tier-specific feed", async () => {
  const app = await read("../app/components/situla-app.jsx");
  assert.ok(app.includes("const premiumCatalog = false;"));
  assert.ok(app.includes("Full access for everyone"));
  assert.ok(app.includes("No membership tiers, watch quotas or cooldowns."));
  assert.doesNotMatch(app, /Explore Situla Premium|VIEW PLANS|planId === "premium"/);
});

test("Main app header and workspace preserve responsive account navigation", async () => {
  const [app, css, announcement] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/globals.css"),
    read("../app/components/announcement-center.jsx")
  ]);
  const search = app.indexOf('className="header-search-wrap">');
  const avatar = app.indexOf('className="header-account-wrap"');
  const notifications = app.indexOf("<AnnouncementCenter onOpen=");
  assert.ok(search >= 0 && avatar > search && notifications > avatar);
  assert.ok(announcement.includes('className="header-notifications-wrap"'));
  assert.ok(app.includes('router.push("/profile")'));
  assert.ok(app.includes('router.push("/login")'));
  assert.ok(app.includes("/api/auth/logout"));
  assert.ok(css.includes(".header-actions"));
  assert.ok(css.includes("@media (max-width:1100px)"));
  assert.ok(css.includes(".header-notification-popover"));
});
