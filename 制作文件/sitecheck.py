"""Shared release checks for browser tests using only public/synthetic fixtures.

Use real HTTP GETs for the online page. Asset tests forbid external requests,
uploads and unrecognised query strings. Routing disables the browser cache,
so timing and service-worker checks run separately in speedcheck.py.
"""
import re
from urllib.parse import urlparse

def public_url(url):
    parts=urlparse(url)
    if (parts.scheme!='https' and not (parts.scheme=='http' and parts.hostname in ('localhost','127.0.0.1'))
        or not parts.hostname or parts.query or parts.fragment or not url.endswith('/')):
        raise ValueError('Use the HTTPS site root with a trailing slash or a local preview server')
    return url

def guard(page,site,errors):
    if not site:
        page.on('request',lambda r:errors.append('unexpected network request') if r.url.startswith('http') else None)
        return
    allowed=re.compile(re.escape(site)+r'(?:assets/[a-z0-9-]+\.[a-f0-9]{24}\.bin)?$')
    def check(route):
        req=route.request
        if req.method=='GET' and allowed.fullmatch(req.url) and not req.post_data_buffer:
            route.continue_()
        else:
            errors.append('unexpected request '+req.method)
            route.abort()
    page.context.route(re.compile(r'^https?://'),check)
    page.set_default_timeout(120000)

def visit(page,url):
    res=page.goto(url,wait_until='load',timeout=180000)
    if url.startswith('http'):
        assert res and res.status==200 and page.url==url and not res.from_service_worker
        release=page.locator('meta[name="atlas-release"]').get_attribute('content',timeout=3000)
        assert re.fullmatch('[0-9a-f]{24}',release)
        print('HTTP',res.status,url,release,flush=True)

def loaded(page):
    page.wait_for_selector('#atlasLoad[aria-busy]',state='detached',timeout=120000)
    assert not page.is_visible('#loadRetry'),'Asset load failed'
