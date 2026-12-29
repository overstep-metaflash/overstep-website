# DNS cutover runbook: blog.overstep.fr to GitHub Pages

Prepared on 2026-12-29. Nothing in this document has been executed. Each step
marked **owner** needs access to the GitHub organization settings or Cloudflare.

## Starting point

Observed on 2026-12-29 through public DNS and HTTP:

| Item | State |
| --- | --- |
| DNS | Cloudflare zone `overstep.fr`; `blog`, `www`, `wp` and the apex are proxied |
| `blog.overstep.fr` | Live WordPress. The proxy hides the origin address |
| Apex and `www` | Redirect to `blog.overstep.fr`; the response body suggests the old host does it |
| `wp.overstep.fr` | Answers HTTP 200 |
| Mail | Cloudflare Email Routing (`MX`, SPF `TXT`): not part of this change |
| CAA | None, so nothing blocks the Let's Encrypt certificate used by Pages |
| Pages | Workflow deployment, no custom domain, organization domain not verified |

## Decision required first

Issue #7 needs the owner's explicit answer, because two behaviours change:

| Request | WordPress today | GitHub Pages |
| --- | --- | --- |
| `/?p=ID` | HTTP 301 to the article | HTTP 200, then a JavaScript redirect |
| `/feed/` | RSS | HTTP 200 HTML that refreshes to `/feed.xml` |

`/comments/feed/`, `/wp-sitemap.xml` and WordPress administration on this host
also disappear. An HTTP redirect for `/feed/` can be added later as a Cloudflare
Single Redirect if the record is proxied. Whether Cloudflare rules can cover the
`?p=ID` map has not been verified.

## Preparation, no visible effect

1. **Owner.** Verify `overstep.fr` in the `overstep-metaflash` organization's
   Pages settings, adding the `TXT` record GitHub gives. This
   [protects the subdomains from takeover](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages).

   ```sh
   dig +short TXT _github-pages-challenge-overstep-metaflash.overstep.fr
   ```

2. **Owner.** Export the Cloudflare zone and keep it outside this public
   repository. Record the exact current `blog` record: type, value, proxy status.
   Rollback is impossible without it.
3. Record the owner's authorization in `docs/releases/` and update the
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
   before touching DNS. This returned 404 on 2026-12-29; it must return 200:

   ```sh
   curl -sS -o /dev/null -w '%{http_code}\n' \
     --connect-to blog.overstep.fr:80:overstep-metaflash.github.io:80 \
     http://blog.overstep.fr/2017/04/07/11-la-fleur-qui-eleve/
   ```

4. **Owner.** In Cloudflare, replace the `blog` address record with:

   | Type | Name | Target | Proxy |
   | --- | --- | --- | --- |
   | `CNAME` | `blog` | `overstep-metaflash.github.io` | DNS only |

   Leave the apex, `www`, `wp`, `MX` and `TXT` records unchanged.
5. Wait for the certificate. GitHub says HTTPS can take
   [up to an hour](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/troubleshooting-custom-domains-and-github-pages);
   HTTPS visitors may see a certificate error meanwhile. Then enforce it:

   ```sh
   gh api repos/overstep-metaflash/overstep-website/pages --jq '.https_certificate.state'
   gh api -X PUT repos/overstep-metaflash/overstep-website/pages -F https_enforced=true
   ```

## Checks after the cutover

- `dig +short CNAME blog.overstep.fr` returns `overstep-metaflash.github.io.`
- Home, an article, a category, an image and an attachment with a Greek path
  return 200 over HTTPS, and blog pages contain no `noindex`.
- `/?p=4044#comment-51953` opens the right article and comment in a browser.
- `/feed.xml` returns XML; refresh a real reader subscription to `/feed/` and
  record the result in #7.
- Menu, Ruffle animations, audio and `/radio/` work in a browser.
- The apex and `www` still redirect to the blog.
- Mail to the domain still arrives.
- **Owner.** Submit `https://blog.overstep.fr/sitemap.xml` in Search Console.

## Rollback

1. **Owner.** Restore the recorded `blog` record, including its proxy status.
2. Remove the custom domain and restore the preview build:

   ```sh
   echo '{"cname":null}' | gh api -X PUT repos/overstep-metaflash/overstep-website/pages --input -
   gh variable delete SITE_BASE_URL --repo overstep-metaflash/overstep-website
   gh workflow run pages.yml --repo overstep-metaflash/overstep-website --ref main
   ```

## Before shutting down the old host

Keep it running until the checks have passed and rollback is no longer needed.
Then move the apex and `www` redirects to Cloudflare, and decide what to do with
`wp.overstep.fr`: all three may depend on that host.

If `blog` is proxied again later, check the zone's SSL/TLS mode first. `Flexible`
contacts the origin over HTTP and can loop with GitHub's HTTPS redirect. The mode
can affect the other hostnames of the zone.
