// WordPress addresses that GitHub Pages cannot redirect with an HTTP status.

const PUBLIC_HOST = 'blog.overstep.fr';

function legacyPath(path, params, posts) {
  if (path === '/' || path === '/index.php') {
    for (const name of ['p', 'attachment_id']) {
      const id = params.get(name);
      if (id && /^\d+$/.test(id) && Object.hasOwn(posts, id)) {
        params.delete(name);
        return posts[id];
      }
    }
    if (/^(rss2?|rdf|atom|feed)$/.test(params.get('feed') ?? '')) {
      params.delete('feed');
      return '/feed.xml';
    }
    const page = params.get('paged');
    if (/^[1-9]\d*$/.test(page ?? '')) {
      params.delete('paged');
      return page === '1' ? '/' : `/page/${page}/`;
    }
    const month = /^(\d{4})(\d{2})$/.exec(params.get('m') ?? '');
    if (month) {
      params.delete('m');
      return `/${month[1]}/${month[2]}/`;
    }
    return path === '/index.php' ? '/' : null;
  }

  // Category and tag feeds are published next to their archive page.
  const feed = /^((?:\/(?:category|tag)\/.+)?)\/feed(?:\/(?:rss2?|rdf|atom|feed))?\/?$/.exec(path);
  if (feed) return `${feed[1]}/feed.xml`;
  if (/^\/author\/[^/]+\/feed\/?$/.test(path)) return '/feed.xml';

  // The blog has one author, whose archive is the home page.
  const author = /^\/author\/[^/]+(\/page\/\d+\/?)?\/?$/.exec(path);
  if (author) return author[1] ? `${author[1].replace(/\/$/, '')}/` : '/';

  if (/^\/wp-sitemap[^/]*\.xml$/.test(path)) return '/sitemap.xml';
  return null;
}

/** Return the permanent redirect target of a request URL, or null. */
export function redirectTarget(requestUrl, posts) {
  const url = new URL(requestUrl);
  const path = legacyPath(url.pathname, url.searchParams, posts);
  if (path !== null) url.pathname = path;
  const insecure = url.protocol === 'http:' && url.hostname === PUBLIC_HOST;
  if (insecure) url.protocol = 'https:';
  return path !== null || insecure ? url.href : null;
}
