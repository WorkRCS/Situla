import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  parseAnnouncementDate,
  getAnnouncementStatus,
  resolveAnnouncementMedia,
  formatAnnouncementDateTime
} from '../src/announcement-utils.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('announcement dates preserve exact instants and publication scheduling is stable', () => {
  const now = new Date('2026-11-12T10:00:00.000Z');
  assert.equal(parseAnnouncementDate(null), null);
  assert.equal(parseAnnouncementDate('not-a-date'), null);
  assert.equal(parseAnnouncementDate('2026-11-12T11:30:00.000Z').toISOString(), '2026-11-12T11:30:00.000Z');
  assert.equal(getAnnouncementStatus('draft', null, now), 'draft');
  assert.equal(getAnnouncementStatus('publish', '2026-11-12T11:00:00.000Z', now), 'scheduled');
  assert.equal(getAnnouncementStatus('publish', '2026-11-12T09:59:59.000Z', now), 'published');
  assert.equal(getAnnouncementStatus('publish', null, now), null);
});


test('announcement date-time formatting accepts a timezone name with explicit date/time fields', () => {
  const value = '2026-11-12T10:15:00.000Z';
  const formatted = formatAnnouncementDateTime(value, 'en-GB');
  assert.equal(typeof formatted, 'string');
  assert.match(formatted, /2026/);
  assert.doesNotMatch(formatted, /Invalid Date/);
  assert.equal(formatAnnouncementDateTime('invalid-date', 'en-GB'), 'Date unavailable');
});

test('announcement media supports uploads, direct image URLs and approved video embeds only', () => {
  assert.deepEqual(resolveAnnouncementMedia('', '/api/announcements/abc/image'), {
    type: 'image', src: '/api/announcements/abc/image'
  });
  assert.equal(resolveAnnouncementMedia('https://cdn.example.com/banner.webp?width=100').type, 'image');
  assert.equal(
    resolveAnnouncementMedia('https://www.youtube.com/watch?v=dQw4w9WgXcQ').src,
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
  );
  assert.equal(
    resolveAnnouncementMedia('https://vimeo.com/123456789').src,
    'https://player.vimeo.com/video/123456789'
  );
  assert.equal(resolveAnnouncementMedia('https://evil-youtube.com/watch?v=dQw4w9WgXcQ').type, 'link');
  assert.equal(resolveAnnouncementMedia('http://cdn.example.com/banner.jpg'), null);
  assert.equal(resolveAnnouncementMedia('javascript:alert(1)'), null);
});

test('announcement API and admin CRUD persist media, schedule and account-scoped read receipts', async () => {
  const app = await read('../src/app.js');
  const admin = await read('../src/admin.js');
  const models = await read('../src/models.js');
  const db = await read('../src/db.js');

  assert.match(app, /app\.get\('\/api\/announcements'/);
  const publicFeedStart = app.indexOf("app.get('/api/announcements'");
  const selectionStart = app.indexOf("const items = await Announcement.find(", publicFeedStart);
  const selectionEnd = app.indexOf(".lean();", selectionStart);
  const selectionQuery = app.slice(selectionStart, selectionEnd);
  assert.ok(selectionQuery.includes("status: { $in: ['published', 'scheduled'] }"));
  assert.ok(selectionQuery.includes("scheduledAt: { $lte: now }"));
  assert.doesNotMatch(selectionQuery, /role:|planId:|segment:|audience:|userId:/);
  assert.match(app, /app\.get\('\/api\/announcements\/:announcementId\/image'/);
  assert.match(app, /app\.post\('\/api\/announcements\/:announcementId\/read'/);
  assert.match(app, /viewerScope/);
  assert.match(app, /AnnouncementRead\.updateOne/);
  assert.match(app, /status: \{ \$in: \['published', 'scheduled'\] \}, scheduledAt: \{ \$lte: new Date\(\) \}/);

  assert.match(admin, /router\.get\('\/announcements'/);
  assert.match(admin, /router\.get\('\/announcements\/:announcementId\/image'/);
  assert.match(admin, /uploadedImageUrl: hasImage \? '\/api\/admin\/announcements\/'/);
  assert.match(admin, /router\.post\('\/announcements'/);
  assert.match(admin, /router\.patch\('\/announcements\/:announcementId'/);
  assert.match(admin, /router\.delete\('\/announcements\/:announcementId'/);
  assert.match(admin, /4 \* 1024 \* 1024/);
  assert.match(admin, /does not match its declared image format/);
  assert.match(admin, /AnnouncementRead\.deleteMany/);

  assert.match(models, /const announcementSchema/);
  assert.match(models, /const announcementReadSchema/);
  assert.match(models, /announcementReadSchema\.index\(\{ userId: 1, announcementId: 1 \}, \{ unique: true \}\)/);
  assert.match(db, /const INDEXED_MODELS = \[[\s\S]*?Announcement, AnnouncementRead/);
  assert.match(db, /initializeDatabaseIndexes/);
  assert.match(db, /INDEXED_MODELS\.map\(\(Model\) => Model\.createIndexes\(\)\)/);
});

test('announcement admin UI retains scheduling, uploads, and dashboard access', async () => {
  const manager = await read('../app/components/announcement-manager.jsx');
  const dashboard = await read('../app/components/admin-dashboard.jsx');
  const utils = await read('../src/announcement-utils.js');
  assert.match(manager, /type="datetime-local"/);
  assert.match(manager, /type="file"/);
  assert.match(manager, /Save draft/);
  assert.match(manager, /Publish \/ schedule/);
  assert.match(manager, /FormData/);
  assert.match(utils, /timeZoneName: 'short'/);
  assert.match(utils, /year: 'numeric'/);
  assert.match(dashboard, /AnnouncementManager/);
  assert.match(dashboard, /activeTab === "announcements"/);
});

test('the unified Movie card share action keeps canonical detail and player routes available', async () => {
  const [app, detailRoute, player, routes] = await Promise.all([
    read('../app/components/new-cinema-app.jsx'),
    read('../app/new/[[...view]]/page.jsx'),
    read('../app/components/movie-media-player.jsx'),
    read('../next.config.mjs')
  ]);
  assert.match(app, /navigator\.share/);
  assert.match(app, /navigator\.canShare/);
  assert.match(app, /files: \[file\]/);
  assert.match(app, /\/api\/share-poster\?url=/);
  assert.match(app, /function mediaRoute/);
  assert.match(app, /className="new-media-share"/);
  assert.match(detailRoute, /NewTitleDetail/);
  assert.match(player, /Vidly Slate player/);
  assert.match(routes, /\/new\/player\/movie/);
});

test('movie and TV poster cards invoke native share with canonical links and poster attachments', async () => {
  const [app, detailRoute, playerRoute] = await Promise.all([
    read('../app/components/new-cinema-app.jsx'),
    read('../app/new/[[...view]]/page.jsx'),
    read('../app/components/movie-media-player.jsx')
  ]);
  assert.match(app, /navigator\.share/);
  assert.match(app, /navigator\.canShare/);
  assert.match(app, /files: \[file\]/);
  assert.match(app, /\/api\/share-poster\?url=/);
  assert.match(app, /function mediaRoute/);
  assert.match(app, /titlePath\("movie", id\)/);
  assert.match(app, /titlePath\("tv", id\)/);
  assert.match(app, /className="new-media-share"/);
  assert.match(app, /kind\.replaceAll\("_", " "\)\.toUpperCase\(\) \+ " · ID: "/);
  assert.match(detailRoute, /NewTitleDetail/);
  assert.match(playerRoute, /normalizeVidlyPlaybackEvent/);
  assert.match(playerRoute, /src=\\{playerUrl \\|\\| "about:blank"\\}/);
  assert.doesNotMatch(playerRoute, /WatchPlayerNavigation|<nav|<button|player-message/);
  assert.match(playerRoute, /moviePlaybackUrl/);
  assert.doesNotMatch(playerRoute, /brightness|WatchPlayerChrome/);
});
