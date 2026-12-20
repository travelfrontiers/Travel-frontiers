"""Fail before upload if the Pages artifact can't serve its guide URLs."""
import json
import re
from html.parser import HTMLParser
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

class Document(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.links = []
        self.alternates = {}
        self.canonical = None
        self.h1 = 0
        self.hero = None
        self.in_body = False
        self.article_text = ""
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, given):
        a = dict(given)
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
sitemap = {node.text for node in ET.parse(out/"sitemap.xml").iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")}
index = json.loads((out/"forum/posts/index.json").read_text(encoding="utf-8"))
cards = Document(out/"forum/index.html").links
assert len(cards) == len(index) and len(cards) > 0
reachable = list((out/"forum/guias").rglob("index.html"))
assert len(reachable) >= len(cards)
for html_file in reachable:
    page = Document(html_file)
    assert page.h1 == 1 and len(page.article_text) > 50 and page.canonical in sitemap, html_file
    assert (out/page.hero.lstrip("/")).read_bytes()[8:12] == b"WEBP"
    for target in page.alternates.values():
        assert target in sitemap
        alt = Document(out/urlsplit(target).path.lstrip("/")/"index.html")
        assert alt.alternates == page.alternates
assert not any("/forum/post.html?" in x for x in sitemap)
assert (out/"CNAME").read_text().strip() == "www.travelfrontiers.pt"
assert not any((out/x).exists() for x in (".git", "src", "n8n", "nas", "supabase", "ICG-132625.pdf"))
for name in ("index.html","en/index.html","fr/index.html","seguros/index.html","forum/post.html",
             "public/site-theme.js","public/site-theme.css","privacy.html","terms.html","robots.txt"):
    assert (out/name).is_file()
for locale, file in [("pt", "index.html"), ("en", "en/index.html"), ("fr", "fr/index.html")]:
    html = (out / file).read_text(encoding="utf-8")
    assert html.count(f'href="https://promo.travelfrontiers.pt/{locale}/pedido" data-request-form-link') >= 6
    assert 'id="cookieModal"' in html and 'id="cookieSaveSettings"' in html
    assert "promotions-fab" not in html and 'onclick="changeLanguage' not in html
    slides = re.findall(r'srcset="(/img/previews/[^"]+)"', html)
    assert len(slides) == html.count('data-lightbox="carousel"') > 0
    assert html.count('data-srcset=') == len(slides) - 1
    assert all((out / image.lstrip("/")).is_file() for image in slides)
for thumbnail in ("IMG_7336.webp", "IMG_8984.webp"):
    assert (out / "img/previews" / thumbnail).stat().st_size < 350000
print(f"Verified {len(cards)} index entries and {len(reachable)} article URLs plus home and legal pages.")
