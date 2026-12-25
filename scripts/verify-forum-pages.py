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
assert len(cards) == len(index) and len(cards) > 0
reachable = list((out/"forum/guias").rglob("index.html"))
assert len(reachable) >= len(cards)
for html_file in reachable:
    page = Document(html_file)
    assert page.h1 == 1 and len(page.article_text) > 50 and page.canonical in sitemap, html_file
    assert page.alternates[page.lang] == page.canonical == origin + "/" + html_file.parent.relative_to(out).as_posix() + "/"
    locale = page.lang.split("-")[0]
    form = f"https://promo.travelfrontiers.pt/{locale}/pedido"
    assert page.contacts == [form, form], html_file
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
    assert "tars-file-upload" not in html
    assert ('id="startChat"' in html) == (locale == "pt")
    assert 'name="referrer"' in html and 'http-equiv="Content-Security-Policy"' in html
    assert html.count(f'href="https://promo.travelfrontiers.pt/{locale}/pedido" data-request-form-link') >= 6
    assert 'id="cookieModal"' in html and 'id="cookieSaveSettings"' in html
    assert "promotions-fab" not in html and 'onclick="changeLanguage' not in html
    slides = re.findall(r'srcset="(/img/previews/[^"]+)"', html)
    assert len(slides) == html.count('data-lightbox="carousel"') > 0
    assert html.count('data-srcset=') == len(slides) - 1
    assert all((out / image.lstrip("/")).is_file() for image in slides)
for name in ["privacy.html", "politica-cookies.html"]:
    notice = (out / name).read_text(encoding="utf-8")
    assert notice.count('#cookie-settings') == 3 and notice.count('<article ') == 3
    assert (out / "public/legal-language.js").is_file()
for thumbnail in ("IMG_7336.webp", "IMG_8984.webp"):
    assert (out / "img/previews" / thumbnail).stat().st_size < 350000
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
    assert not any((out / name).exists() for name in ('admin', 'legacy-app', 'public/email-signature.png'))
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
        scripts = [s for s in tags['script'] if s.get('src','').startswith('/script.js?')]
        assert len(scripts)==1 and 'defer' in scripts[0]
        versions.add(scripts[0]['src'])
        for a in tags['img']:
            src = a.get('src') or a['data-src']
            assert src.endswith('.webp') and a['decoding']=='async', a
            with Image.open(out/src.lstrip('/')) as img:
                assert img.size == (int(a['width']),int(a['height'])), a
            if 'carousel-img' in a.get('class',''):
                assert src.startswith('/img/previews/'), a
    assert len(versions)==1
    for name in ['privacy.html','politica-cookies.html','terms.html']:
        tags = Audit(out/name).tags
        assert len(tags['h1']) == 1, name
        assert [x['href'] for x in tags['link'] if x.get('rel')=='canonical'] == [origin+'/'+name], name
        descriptions = [x['content'] for x in tags['meta'] if x.get('name')=='description']
        assert len(descriptions) == 1 and descriptions[0].strip(), name
        assert sitemap[origin+'/'+name], name
    insurance = Audit(out/'seguros/index.html').tags
    assert len(insurance['h1']) == 1
    assert {'comparacao', 'compare', 'email-plan'} <= {
        attrs.get('id') for items in insurance.values() for attrs in items
    }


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
            assert image.get('alt','').strip(), (path,image)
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
