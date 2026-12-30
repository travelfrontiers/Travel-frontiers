"""Fail before upload if the Pages artifact can't serve its guide URLs."""
import json
import re
from html.parser import HTMLParser
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from urllib.parse import parse_qs, urlsplit
from datetime import date

class Document(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.links = []
        self.contacts = []
        self.quote = None
        self.lang = None
        self.alternates = {}
        self.canonical = None
        self.h1 = 0
        self.hero = None
        self.in_body = False
        self.article_text = ""
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, given):
        a = dict(given)
        if tag == "html":
            self.lang = a.get("lang")
        if "data-request-form-link" in a:
            self.contacts.append(a["href"])
        if a.get("id") == "guideQuote":
            assert "hidden" not in a
            self.quote = urlsplit(a["href"])
        if tag == "h1":
            self.h1 += 1
        if a.get("id") == "postBody":
            self.in_body = True
        if a.get("id") == "postImage":
            self.hero = a["src"]
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a["href"]
        if tag == "link" and a.get("rel") == "alternate":
            self.alternates[a["hreflang"]] = a["href"]
        if tag == "a" and (a.get("href") or "").startswith("/forum/guias/"):
            self.links.append(a["href"])

    def handle_endtag(self, tag):
        if tag == "div" and self.in_body:
            self.in_body = False

    def handle_data(self, data):
        if self.in_body:
            self.article_text += data.strip()

out = Path(sys.argv[1])
origin = "https://www.travelfrontiers.pt"
sitemap = {}
for url in ET.parse(out / "sitemap.xml").getroot():
    location = url.findtext("{*}loc")
    assert location.startswith(origin + "/") and location not in sitemap, location
    stamp = url.findtext("{*}lastmod")
    if stamp:
        date.fromisoformat(stamp)
    sitemap[location] = stamp
index = json.loads((out/"forum/posts/index.json").read_text(encoding="utf-8"))
cards = Document(out/"forum/index.html").links
assert len(set(cards)) == len(index) and len(cards) > 0
reachable = list((out/"forum/guias").rglob("index.html"))
assert len(reachable) >= len(cards)
for html_file in reachable:
    page = Document(html_file)
    assert page.h1 == 1 and len(page.article_text) > 50 and page.canonical in sitemap, html_file
    assert page.alternates[page.lang] == page.canonical == origin + "/" + html_file.parent.relative_to(out).as_posix() + "/"
    locale = page.lang.split("-")[0]
    form = f"https://promo.travelfrontiers.pt/{locale}/pedido"
    assert "id=\"postBody\"" in html_file.read_text()
    assert page.quote and page.quote.geturl().split("?")[0] == form, html_file
    assert parse_qs(page.quote.query).get("destination"), html_file
    for target in page.links:
        assert origin + target in sitemap and origin + target != page.canonical, (html_file, target)
        linked = Document(out / target.lstrip("/") / "index.html")
        assert linked.lang == page.lang, (html_file, target)
    markup = html_file.read_text(encoding="utf-8")
    schema = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', markup)[1])
    assert sitemap[page.canonical] == schema.get("dateModified", schema["datePublished"]), html_file
    assert (out/page.hero.lstrip("/")).read_bytes()[8:12] == b"WEBP"
    for target in page.alternates.values():
        assert target in sitemap
        alt = Document(out/urlsplit(target).path.lstrip("/")/"index.html")
        assert alt.alternates == page.alternates
assert not any("/forum/post.html" in x for x in sitemap)
assert {x for x in sitemap if x.startswith(origin + "/forum/guias/")} == {
    origin + "/" + page.parent.relative_to(out).as_posix() + "/" for page in reachable
}
assert (out/"CNAME").read_text().strip() == "www.travelfrontiers.pt"
assert not any((out/x).exists() for x in (".git", "src", "n8n", "nas", "supabase", "ICG-132625.pdf"))
for name in ("index.html","en/index.html","fr/index.html","seguros/index.html","forum/post.html",
             "public/site-theme.js","public/site-theme.css","privacy.html","terms.html","robots.txt"):
    assert (out/name).is_file()
for locale, file in [("pt", "index.html"), ("en", "en/index.html"), ("fr", "fr/index.html")]:
    html = (out / file).read_text(encoding="utf-8")
    if locale != "pt":
        assert f'href="/privacy.html?lang={locale}"' in html
        assert not re.search(r'<meta [^>]*(recruit|recrut)', html, re.I)
    assert ('id="startChat"' in html) == (locale == "pt")
    assert 'name="referrer"' in html and 'http-equiv="Content-Security-Policy"' in html
    assert 'data-do="quote"' in html and 'id="scene"' in html
    assert 'id="cookieModal"' in html and 'id="cookieSaveSettings"' in html
for name in ["privacy.html", "politica-cookies.html"]:
    notice = (out / name).read_text(encoding="utf-8")
    assert notice.count('#cookie-settings') == 3 and notice.count('<article ') == 3
    assert (out / "public/legal-language.js").is_file()
print(f"Verified {len(cards)} index entries and {len(reachable)} article URLs plus home and legal pages.")

# Checks against the generated Pages files, including the legacy post redirect.
from PIL import Image

class Audit(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = {}
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, given):
        a = dict(given)
        self.tags.setdefault(tag, []).append(a)
        if tag == 'a' and a.get('target') == '_blank':
            assert {'noopener', 'noreferrer'} <= set(a.get('rel', '').split()), a
        if tag == 'script' and a.get('src', '').startswith('/public/site-theme.js'):
            assert 'defer' in a, a


def audit_landing():
    assert not any((out / name).exists() for name in ('legacy-app', 'public/email-signature.png'))
    # The historic /admin shortcut must stay available without exposing CRM data.
    admin = out / 'admin'
    assert {p.relative_to(admin).as_posix() for p in admin.rglob('*')} == {'index.html'}
    tags = Audit(admin / 'index.html').tags
    target = 'https://promo.travelfrontiers.pt/admin/comissoes'
    assert [a.get('content') for a in tags['meta'] if a.get('http-equiv', '').lower() == 'refresh'] == ['0; url=' + target]
    assert [a.get('content') for a in tags['meta'] if a.get('name') == 'robots'] == ['noindex, nofollow']
    assert [a.get('href') for a in tags['a']] == [target]
    assert 'script' not in tags
    assert not any(url.rstrip('/') == origin + '/admin' for url in sitemap)
    robots = (out/'robots.txt').read_text()
    assert robots == (out/'public/robots.txt').read_text()
    assert 'User-agent: *' in robots.splitlines() and 'Sitemap: '+origin+'/sitemap.xml' in robots.splitlines()
    for path in (out/'img').glob('*.webp'):
        with Image.open(path) as image:
            assert max(image.size) <= 1600, path
    versions = set()
    for filename in ['index.html','en/index.html','fr/index.html']:
        content = (out/filename).read_text(encoding='utf-8')
        tags = Audit(out/filename).tags
        assert 'LocalBusiness' not in content and '"TravelAgency"' in content
        for schema in re.findall(r'<script type="application/ld\+json">(.*?)</script>',content,re.S):
            json.loads(schema)
        scripts = [s for s in tags['script'] if s.get('src','').startswith('/v2/app.js?')]
        assert len(scripts)==1 and 'defer' in scripts[0]
        versions.add(scripts[0]['src'])
        for a in tags['img']:
            assert a['src'].endswith('.webp') and 'alt' in a, a
            assert (out/a['src'].lstrip('/')).is_file(),a
    assert len(versions)==1
    for name in ['privacy.html','politica-cookies.html','terms.html']:
        tags = Audit(out/name).tags
        assert len(tags['h1']) == 1, name
        assert [x['href'] for x in tags['link'] if x.get('rel')=='canonical'] == [origin+'/'+name], name
        descriptions = [x['content'] for x in tags['meta'] if x.get('name')=='description']
        assert len(descriptions) == 1 and descriptions[0].strip(), name
        assert sitemap[origin+'/'+name], name
    for path in out.rglob("*"):
        if path.suffix in (".html",".js",".json",".xml",".css"):
            value = path.read_text().lower()
            assert not re.search("gup" + r"i\s*travel|126" + "67", value), path
    for prefix in ("", "en/", "fr/"):
        insurance = (out/prefix/"seguros/index.html").read_text()
        assert 'id="plusTitle"' in insurance and 'email-plan' not in insurance
        assert 'data-action="insurance"' in insurance
    for url in sitemap:
        target = out/urlsplit(url).path.lstrip("/")
        if target.is_dir(): target = target/"index.html"
        assert target.is_file(), url
        assert Document(target).canonical == url, url

def audit_guides():
    for path in [out/'forum/index.html',out/'forum/post.html',*reachable]:
        tags = Audit(path).tags
        expected = origin+'/forum/' if path.parent == out/'forum' else origin+'/'+path.parent.relative_to(out).as_posix()+'/'
        legacy = path == out/'forum/post.html'
        canonicals = [x['href'] for x in tags['link'] if x.get('rel')=='canonical']
        assert canonicals == ([] if legacy else [expected]), path
        noindex = any('noindex' in m.get('content','').lower() for m in tags['meta'] if m.get('name')=='robots')
        assert noindex == legacy, path
        for image in tags['img']:
            assert 'alt' in image, (path,image)
            if image['src'].startswith('/v2/'): continue
            assert image['alt'].strip(), (path,image)
            with Image.open(out/image['src'].lstrip('/')) as source:
                assert source.size == (int(image['width']), int(image['height'])), (path,image)
        for attr,key in [('name','description'),('property','og:title'),('property','og:description'),('property','og:image'),('property','og:url')]:
            values=[m['content'] for m in tags['meta'] if m.get(attr)==key]
            assert len(values)==1 and values[0].strip(),(path,key)
            if key=='og:url':
                assert values[0]==expected,path


audit_landing()
audit_guides()
print('Verified WebP bounds, dimensions, metadata, site exclusions, contacts and legal pages.')
