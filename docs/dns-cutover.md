# DNS cutover runbook: blog.overstep.fr to GitHub Pages

Prepared on 2026-12-29. Nothing in this document has been executed. Each step
marked **owner** needs access to the GitHub organization settings or Cloudflare.

## Starting point

Observed on 2026-12-29 through public DNS and HTTP:

| Item | State |
| --- | --- |
| DNS | Cloudflare zone `overstep.fr`; `blog`, `www`, `wp` and the apex are proxied |
| `blog.overstep.fr` | Live WordPress. The proxy hides the origin address |
| Apex and `www` | The old host redirects to the blog home page, over `http://` and without the path. `/radio/` still shows the old radio |
| `wp.overstep.fr` | Answers HTTP 200 |
| Mail | Cloudflare Email Routing (`MX`, SPF `TXT`): not part of this change |
| CAA | None, so nothing blocks the Let's Encrypt certificate used by Pages |
| Pages | Workflow deployment, no custom domain, organization domain not verified |

## Redirects

The owner rejected JavaScript redirects on 2026-12-29: old addresses must keep
real HTTP redirects to protect search ranking. GitHub Pages cannot provide them,
and Cloudflare Bulk Redirects [cannot match a query string](https://developers.cloudflare.com/rules/url-forwarding/bulk-redirects/reference/url-components/).
The Worker in `workers/legacy-redirects/` therefore runs in front of Pages, so
`blog` must stay **proxied**:

| Old address | HTTP 301 to |
| --- | --- |
| `/?p=ID`, `/?attachment_id=ID` (491 identifiers) | The article or attachment |
| `/feed/` and its variants, `/?feed=rss2` | `/feed.xml` |
| `/category/…/feed/`, `/tag/…/feed/` | The `feed.xml` of that archive |
| `/?paged=N`, `/?m=YYYYMM` | `/page/N/`, `/YYYY/MM/` |
| `/author/…/` | The home page: the blog has one author |
| `/wp-sitemap*.xml` | `/sitemap.xml` |
| `http://` | `https://`, in the same hop |

On 2026-12-29, 552 of the 553 addresses in the WordPress sitemaps existed at the
same path in the new build; the other one is the author archive. Comment feeds are
not kept. An unknown `?p=ID` shows the home page, where WordPress returned a 404.

The [Workers free plan](https://developers.cloudflare.com/workers/platform/limits/)
allows 100,000 requests per day for the account, images included.

## Preparation, no visible effect

1. **Owner.** Verify `overstep.fr` in the `overstep-metaflash` organization's
   Pages settings, adding the `TXT` record GitHub gives. This
   [protects the subdomains from takeover](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages).

   ```sh
   dig +short TXT _github-pages-challenge-overstep-metaflash.overstep.fr
   ```

2. **Owner.** Export the Cloudflare zone and keep it outside this public
   repository. Record the current `blog` record (type, value, proxy status) and
   the zone's SSL/TLS mode. Rollback is impossible without them.
3. **Owner.** Deploy the Worker without a route, then check a redirect on the
   `workers.dev` address it prints. Expect a 301. Only redirects work there.

   ```sh
   cd workers/legacy-redirects
   npx wrangler@4.177.0 login
   npx wrangler@4.177.0 deploy
   curl -sI 'https://overstep-legacy-redirects.<account>.workers.dev/?p=4044'
   ```

4. Record the owner's authorization in `docs/releases/` and update the
   `release_approval` target in `docs/media-rights.json`.

## Cutover, in one window

GitHub asks for the custom domain to be set
[before the DNS record](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).
Once it is set, expect the `github.io` preview to redirect to the
domain, which still serves WordPress until step 4.

1. Set the custom domain. A workflow deployment ignores a `CNAME` file; do not add one.

   ```sh
   gh api -X PUT repos/overstep-metaflash/overstep-website/pages -f cname=blog.overstep.fr
   ```

2. Build for the root domain. This removes the preview's `/overstep-website/`
   prefix and the `noindex` marker on blog pages.

   ```sh
   gh variable set SITE_BASE_URL --repo overstep-metaflash/overstep-website --body https://blog.overstep.fr/
   gh workflow run pages.yml --repo overstep-metaflash/overstep-website --ref main
   ```

3. Wait for the deployment, then check the new site through GitHub's servers
   before touching DNS. This returned 404 on 2026-12-29; **stop unless it returns
   200**. `-k` is needed because GitHub presents its `*.github.io` certificate:

   ```sh
   curl -skS -o /dev/null -w '%{http_code}\n' \
     --connect-to blog.overstep.fr:443:overstep-metaflash.github.io:443 \
     https://blog.overstep.fr/2017/04/07/11-la-fleur-qui-eleve/
   ```

4. **Owner.** In Cloudflare, make these three changes one after the other:

   1. DNS: replace the `blog` address record with a `CNAME` to
      `overstep-metaflash.github.io`, **Proxied**. Leave the apex, `www`, `wp`,
      `MX` and `TXT` records unchanged: the apex and `www` must stay proxied.
   2. Rules > Configuration Rules: for hostname `blog.overstep.fr`, set SSL to
      **Full**. `Full (strict)` would reject GitHub's certificate, and `Flexible`
      can loop. The rule leaves the other hostnames alone.
   3. Workers: add the route `blog.overstep.fr/*` to `overstep-legacy-redirects`,
      with the request limit set to **Fail open**.

   Then purge the Cloudflare cache for `blog.overstep.fr`.

5. **Owner.** Once `blog` answers from the new site, send `overstep.fr` and
   `www.overstep.fr` to it. Create one
   [Single Redirect](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/)
   (Rules > Redirect Rules):

   | Field | Value |
   | --- | --- |
   | Custom filter expression | `(http.host in {"overstep.fr" "www.overstep.fr"})` |
   | Type | Dynamic |
   | Target expression | `concat("https://blog.overstep.fr", http.request.uri.path)` |
   | Status code | 301 |
   | Preserve query string | Enabled |

   Do not use a `*overstep.fr` wildcard: it would also match `blog` and loop.
   The rule keeps the path, so `/radio/` opens the new playlist page and
   `/metaflash/` the restored section. Unknown paths return a 404 instead of the
   home page. Cloudflare answers without contacting the old host.

Visitors keep Cloudflare's certificate throughout, so there is no wait for a
GitHub certificate. `Full` encrypts the connection to GitHub but does not validate
its certificate.

## Checks after the cutover

```sh
for path in '/?p=4044' '/?attachment_id=3357' /feed/ /category/40-jours/feed/ \
  /author/ladje/ /wp-sitemap.xml /2017/04/07/11-la-fleur-qui-eleve \
  /2017/04/07/11-la-fleur-qui-eleve/ /feed.xml /sitemap.xml /radio/; do
  curl -s -o /dev/null -w "$path %{http_code} %{redirect_url}\n" "https://blog.overstep.fr$path"
done
```

- The first seven return 301 to an `https://` address, and the others return 200.
- Blog pages contain no `noindex`, and `http://blog.overstep.fr/` returns a 301.
- `/?p=4044#comment-51953` opens the right article and comment in a browser.
- Refresh a real reader subscription to `/feed/` and record the result in #7.
- Menu, Ruffle animations, audio and `/radio/` work in a browser.
- The apex and `www` redirect with a 301 to `https://blog.overstep.fr`, keeping
  the path and query, and mail still arrives:

  ```sh
  for host in overstep.fr www.overstep.fr; do for path in / /radio/ '/?p=4044'; do
    curl -s -o /dev/null -w "$host$path %{http_code} %{redirect_url}\n" "https://$host$path"
  done; done
  ```

- **Owner.** Submit `https://blog.overstep.fr/sitemap.xml` in Search Console and
  watch its indexing report over the following weeks.

## Rollback

1. **Owner.** Remove the Redirect Rule, the Worker route and the Configuration Rule,
   then restore the
   recorded `blog` record, including its proxy status. Purge the cache.
2. Remove the custom domain and restore the preview build:

   ```sh
   echo '{"cname":null}' | gh api -X PUT repos/overstep-metaflash/overstep-website/pages --input -
   gh variable delete SITE_BASE_URL --repo overstep-metaflash/overstep-website
   gh workflow run pages.yml --repo overstep-metaflash/overstep-website --ref main
   ```

Browsers cache permanent redirects. After a rollback, `/feed.xml` and
`/sitemap.xml` may stay in some caches although WordPress does not serve the first.

## Before shutting down the old host

Keep it running until the checks have passed and rollback is no longer needed.
The apex and `www` no longer need it once the Redirect Rule works, but their
proxied DNS records must remain. Decide first what to do with `wp.overstep.fr`,
which may still depend on it.
