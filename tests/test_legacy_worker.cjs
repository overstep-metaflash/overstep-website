const test = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');

const posts = require('../static/legacy-posts.json');
const load = () => import(resolve(__dirname, '../workers/legacy-redirects/redirects.mjs'));
const site = 'https://blog.overstep.fr';

const redirected = {
  // Post and attachment identifiers; the browser keeps the #comment fragment.
  '/?p=4044': '/2017/04/07/11-la-fleur-qui-eleve/',
  '/index.php?p=4044': '/2017/04/07/11-la-fleur-qui-eleve/',
  '/index.php': '/',
  '/?p=4044&utm=x': '/2017/04/07/11-la-fleur-qui-eleve/?utm=x',
  '/?attachment_id=3357': '/2014/05/13/dans-cette-foret/rdv/',
  '/?p=3384': '/2014/04/18/%CF%83%CE%BF%CF%86i%CE%B1/magnamatter/',
  // Feeds
  '/feed': '/feed.xml',
  '/feed/': '/feed.xml',
  '/feed/atom/': '/feed.xml',
  '/?feed=rss2': '/feed.xml',
  '/category/40-jours/feed/': '/category/40-jours/feed.xml',
  '/tag/step/feed/': '/tag/step/feed.xml',
  // Other WordPress addresses
  '/?paged=2': '/page/2/',
  '/?m=201704': '/2017/04/',
  '/author/ladje/': '/',
  '/author/ladje/feed/': '/feed.xml',
  '/author/ladje/page/3/': '/page/3/',
  '/wp-sitemap.xml': '/sitemap.xml',
  '/wp-sitemap-posts-post-1.xml': '/sitemap.xml',
};

const untouched = ['/', '/?utm=x', '/?p=999999', '/?p=abc', '/?p=', '/?p=toString', '/?p=__proto__',
  '/?p=//evil.example', '/?feed=comments-rss2', '/?paged=0', '/?m=2017', '/feed.xml', '/sitemap.xml',
  '/comments/feed/', '/2017/04/07/11-la-fleur-qui-eleve/', '/2017/04/07/11-la-fleur-qui-eleve/?p=4044',
  '/wp-content/uploads/2012/04/saison6_131-1024x576.jpg'];

test('maps WordPress addresses to their published equivalents', async () => {
  const { redirectTarget } = await load();
  for (const [from, to] of Object.entries(redirected)) {
    assert.equal(redirectTarget(site + from, posts), site + to, from);
  }
});

test('leaves every other address to the origin', async () => {
  const { redirectTarget } = await load();
  for (const path of untouched) assert.equal(redirectTarget(site + path, posts), null, path);
});

test('never redirects a destination again', async () => {
  const { redirectTarget } = await load();
  for (const to of Object.values(redirected)) assert.equal(redirectTarget(site + to, posts), null, to);
});

test('resolves all known identifiers on the same host', async () => {
  const { redirectTarget } = await load();
  assert.equal(Object.keys(posts).length, 491);
  for (const [id, path] of Object.entries(posts)) {
    assert.equal(redirectTarget(`${site}/?p=${id}`, posts), new URL(path, site).href, id);
  }
});

test('upgrades the public host to HTTPS in a single hop', async () => {
  const { redirectTarget } = await load();
  const http = 'http://blog.overstep.fr';
  assert.equal(redirectTarget(http + '/radio/?a=1', posts), site + '/radio/?a=1');
  assert.equal(redirectTarget(http + '/?p=4044', posts), site + '/2017/04/07/11-la-fleur-qui-eleve/');
  assert.equal(redirectTarget('http://localhost:8787/radio/', posts), null);
});
