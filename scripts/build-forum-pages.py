"""Generate the public, static Pages artifact. Never edit bot input or source photos."""
from collections import Counter
from datetime import date
import argparse
import html
import json
from pathlib import Path
import re
import shutil
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

from markdown_it import MarkdownIt
import nh3
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://www.travelfrontiers.pt"
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
ID = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
LANGS = {"pt": "pt-PT", "en": "en", "fr": "fr"}
SITE_ROOT = """CNAME index.html favicon.ico og-image.png robots.txt sitemap.xml
style.css script.js landing-theme.css site-navigation.css privacy.js
privacy.html terms.html politica-cookies.html promotions.html""".split()
SITE_TREES = ["admin", "en", "fr", "img", "legacy-app", "public", "seguros"]
SAFE_TAGS = {"p", "h2", "h3", "h4", "h5", "h6", "a", "ul", "ol", "li", "strong", "b", "em", "i",
             "blockquote", "br", "hr", "code", "pre", "table", "caption", "thead", "tbody", "tr", "th", "td"}
MD = MarkdownIt("commonmark", {"html": False}).enable("table")
MARKER = "<!-- FORUM_GENERATED_HEAD -->"
FIELDS = ["title", "title_pt", "title_fr", "excerpt", "excerpt_pt", "excerpt_fr", "readTime", "readTime_pt",
          "readTime_fr", "thumbnail", "tags", "destination", "category", "date", "author", "likes"]
# Repeated names/proper nouns don't prove language. These legacy French bodies were
# translated but shipped with Portuguese titles. Do not edit the bot's JSON.
FR_TITLES = {
    "3-dias-em-paris-arquitetura-e-gastronomia": "Paris en trois jours : architecture et gastronomie",
    "4-dias-costa-amalfitana-italia-imperdiveis": "Quatre jours sur la côte amalfitaine : les incontournables",
    "4-dias-em-praga-historia-e-gastronomia": "Quatre jours à Prague : histoire et gastronomie",
    "melhores-mercados-de-natal-escapadinha-tres-dias": "Marchés de Noël en Europe : où passer trois jours",
    "quioto-japan": "Les trésors cachés de Kyoto",
    "sargaco-nas-caraibas-e-dicas-para-ferias": "Sargasses dans les Caraïbes : conseils pour le voyage",
}
WORDS = {lang: set(words.split()) for lang, words in {
    "pt": "que não uma para com dos das são mais onde pelo pela pelos viagem esta este ficar como você sua são foi ao vale sobre muito os num nos na pode leste",
    "en": "the is are have you your their from with into will can would should which while what about were most this these that each some it's stay visit outside and",
    "fr": "les une des dans pour avec sur vous votre vos leurs c'est n'est qu'il l'on qui sont très cette aux plutôt peut faire quand chez sans cette depuis entre",
}.items()}
BY = {"pt": "por", "en": "by", "fr": "par"}
SLUG = {"quioto-japan": "quioto"}

def text(value):
    return value.strip() if isinstance(value, str) else ""

def normalized(value):
    return " ".join(re.findall(r"[^\W\d_]+", re.sub(r"<[^>]+>", " ", value).casefold()))

def body_language(value):
    words = Counter(normalized(value).split())
    ranks = sorted(((sum(words[w] for w in indicators), lang) for lang, indicators in WORDS.items()), reverse=True)
    return ranks[0][1] if ranks[0][0] >= 3 and ranks[0][0] > ranks[1][0] * 1.15 else None

def languages(post):
    pt = text(post.get("content_pt")) or text(post.get("content"))
    if not pt:
        raise ValueError(f"{post['id']}: missing Portuguese article text")
    if body_language(pt) not in (None, "pt"):
        raise ValueError(f"{post['id']}: Portuguese article text appears to be in another language")
    result = {"pt": pt}
    for lang, field in (("en", "content"), ("fr", "content_fr")):
        body = text(post.get(field))
        if body and normalized(body) != normalized(pt) and body_language(body) == lang:
            result[lang] = body
    return result

def title_for(post, lang):
    if lang == "fr" and post["id"] in FR_TITLES and body_language(text(post.get("title_fr"))) != "fr":
        return FR_TITLES[post["id"]]
    return text(post.get("title" if lang == "en" else f"title_{lang}")) or text(post.get("title"))

def full_path(id, lang):
    return f"/forum/guias/{SLUG.get(id,id)}/" + ("" if lang == "pt" else lang + "/")

def esc(value):
    return html.escape(str(value), quote=True)

def json_script(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")

def article_html(value):
    looks_html = re.match(r"\s*<(?:p|h[1-6]|div|ul|ol|blockquote|section)(?:\s|>)", value, re.I)
    rendered = value if looks_html else MD.render(value)
    rendered = re.sub(r"(<\/?)[hH]1(?=[\s>])", r"\1h2", rendered)
    return nh3.clean(rendered, tags=SAFE_TAGS, url_schemes={"https", "http"},
                     clean_content_tags={"script", "style", "iframe", "object"},
                     attributes={"a": {"href", "title"}}, link_rel="noopener noreferrer")

def description(post, lang, body):
    candidate = text(post.get("excerpt" if lang == "en" else "excerpt_"+lang))
    if (lang == "pt" or body_language(candidate) == lang) and len(candidate) >= 55:
        value = candidate
    else:
        value = html.unescape(re.sub(r"<[^>]+>", " ", article_html(body)))
    value = " ".join(value.split())
    return value if len(value) <= 165 else value[:163].rsplit(" ", 1)[0] + "…"

def replace_once(template, old, new):
    if template.count(old) != 1:
        raise ValueError(f"Forum template marker missing or duplicated: {old}")
    return template.replace(old, new, 1)

def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")

def write_json(path, data):
    write(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")

def optimize(root, out, value, cache):
    value = text(value)
    if value in cache:
        return cache[value]
    u = urlsplit(value)
    path = u.path.removeprefix("./").removeprefix("/forum/")
    if u.scheme or u.netloc or not re.fullmatch(r"img/[\w.-]+\.(?:png|jpe?g|webp)", path, re.I | re.ASCII):
        raise ValueError(f"Invalid local Forum thumbnail: {value!r}")
    src = root / "forum" / path
    if not src.is_file() or src.is_symlink():
        raise ValueError(f"Missing Forum thumbnail: {value!r}")
    target = "/forum/img/otimizadas/" + src.stem + "-" + src.suffix[1:].lower() + ".webp"
    dest = out / target.lstrip("/")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as file:
        im = ImageOps.exif_transpose(file)
        im.thumbnail((1440, 1000), Image.Resampling.LANCZOS)
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
        im.save(dest, format="WEBP", quality=83, method=5)
        cache[value] = (target, im.width, im.height)
    return cache[value]

def sitemap(root, out, pages):
    ET.register_namespace("", NS)
    tag = lambda n: f"{{{NS}}}{n}"
    tree = ET.parse(root / "sitemap.xml")
    top = tree.getroot()
    for entry in list(top):
        loc = entry.findtext(tag("loc"), default="")
        if urlsplit(loc).path == "/forum/post.html":
            top.remove(entry)
    for path, lastmod in pages:
        entry = ET.SubElement(top, tag("url"))
        ET.SubElement(entry, tag("loc")).text = ORIGIN + path
        if lastmod:
            ET.SubElement(entry, tag("lastmod")).text = lastmod
    ET.indent(tree, space="  ")
    tree.write(out / "sitemap.xml", encoding="utf-8", xml_declaration=True)

def static_page(template, post, lang, body, routes, image):
    id = post["id"]
    url = ORIGIN + routes[id][lang]
    path, w, h = image
    title = title_for(post, lang)
    desc = description(post, lang, body)
    alternates = {LANGS[k]: ORIGIN+v for k,v in routes[id].items()}
    alternates["x-default"] = ORIGIN+routes[id]["pt"]
    schema = {"@context":"https://schema.org","@type":"Article","headline":title,"description":desc,
              "mainEntityOfPage":url,"image":ORIGIN+path,"inLanguage":LANGS[lang],
              "author":{"@type":"Person","name":post["author"]},
              "publisher":{"@type":"Organization","name":"Travel Frontiers","url":ORIGIN+"/"},
              "datePublished":post["date"]}
    updated = text(post.get("updated_at"))[:10]
    if updated:
        schema["dateModified"] = date.fromisoformat(updated).isoformat()
    head = f'<link rel="canonical" href="{esc(url)}">\n<meta name="description" content="{esc(desc)}">\n'
    head += "\n".join(f'<link rel="alternate" hreflang="{k}" href="{esc(v)}">' for k,v in alternates.items())
    for k,v in {"type":"article","title":title,"description":desc,"url":url,"image":ORIGIN+path}.items():
        head += f'\n<meta property="og:{k}" content="{esc(v)}">'
    head += '\n<meta name="twitter:card" content="summary_large_image">'
    head += f'\n<script type="application/ld+json">{json_script(schema)}</script>'
    ui = {key:post[key] for key in ["id","author","date","destination","tags","likes","affiliateLink","cta","relatedPosts"] if key in post}
    ui.update(title=title,title_pt=title,title_fr=title,readTime=text(post.get("readTime" if lang=="en" else f"readTime_{lang}")),thumbnail=path)
    head += f'\n<script id="forum-guide-data" type="application/json">{json_script(ui)}</script>'
    head += f'\n<script id="forum-guide-routes" type="application/json">{json_script(routes)}</script>'
    page = replace_once(template, MARKER, head)
    page = replace_once(page, '<html lang="pt">', f'<html lang="{LANGS[lang]}" data-guide="{id}" data-guide-language="{lang}">')
    page = replace_once(page, '<title>Post - Travel Frontiers Forum</title>', f'<title>{esc(title)} | Travel Frontiers</title>')
    page = replace_once(page, '<article id="postContent" class="post-article hidden">', '<article id="postContent" class="post-article">')
    page = re.sub(r'    *<div id="postLoading"[^>]+>[^<]+</div>', '        <div id="postLoading" class="hidden"></div>',page,count=1)
    page = replace_once(page, '<h1 id="postTitle"></h1>',f'<h1 id="postTitle">{esc(title)}</h1>')
    for tag in ["Author","Date","ReadTime","Destination"]:
        values = {"Author":BY[lang]+" "+post["author"],"Date":post["date"],
                  "ReadTime":ui["readTime"],"Destination":post["destination"]}
        page = re.sub(f'(<span id="post{tag}"[^>]+>)(</span>)',
                      lambda m:m[1]+esc(values[tag])+m[2], page,count=1)
    page = replace_once(page, '<img id="postImage" src="" alt="" class="post-thumbnail">',
                        f'<img id="postImage" src="{path}" alt="{esc(title)}" width="{w}" height="{h}" fetchpriority="high" class="post-thumbnail">')
    page = replace_once(page, '<div id="postBody" class="post-text"></div>',
                        f'<div id="postBody" class="post-text">{article_html(body)}</div>')
    return page

def landing_previews(root, out):
    """Resize the card and slide sources only in the Pages bundle. Leave lightbox URLs intact."""
    folder = out / "img/previews"
    folder.mkdir(exist_ok=True)

    def preview(name, width):
        target = folder / (Path(name).stem + ".webp")
        if not target.exists():
            with Image.open(root / "img" / name) as original:
                image = ImageOps.exif_transpose(original)
                image.thumbnail((width, width), Image.Resampling.LANCZOS)
                image.save(target, "WEBP", quality=80)
        return "/img/previews/" + target.name

    for name in set(re.findall(r"image: '/img/([A-Za-z0-9_-]+\.jpeg)'", (root/"script.js").read_text())):
        preview(name, 800)

    for path in ["index.html", "en/index.html", "fr/index.html"]:
        page = out / path
        markup = page.read_text(encoding="utf-8")
        markup = replace_once(markup, '<div class="services-grid">', '<div class="services-grid" data-previews="/img/previews/">')
        before, gallery = markup.split('<section id="gallery">', 1)
        slides, after = gallery.split("</section>", 1)
        slides = re.sub(r'srcset="/?img/([A-Za-z0-9_-]+\.webp)"',
                        lambda m: 'srcset="' + preview(m[1], 1200) + '"', slides)
        write(page, before + '<section id="gallery">' + slides + "</section>" + after)


def build(root, out):
    if out.exists():
        raise ValueError(f"Use a fresh output directory to avoid mixing revisions: {out}")
    out.mkdir(parents=True)
    for name in SITE_ROOT:
        shutil.copy2(root / name,out / name)
    for name in SITE_TREES:
        shutil.copytree(root / name,out / name)
    landing_previews(root, out)
    src = root / "forum"
    forum = out / "forum"
    forum.mkdir()
    for name in ["index.html","post.html","script.js","style.css"]:
        shutil.copy2(src / name, forum / name)
    for name in ["img","comments"]:
        shutil.copytree(src / name, forum / name)
    (out / ".nojekyll").touch()
    cache = {}
    posts = {}
    variants = {}
    seen = set()
    for p in sorted((src/"posts").glob("*.json")):
        if p.stem == "index":
            continue
        post = json.loads(p.read_text(encoding="utf-8"))
        if p.stem != post.get("id") or not ID.fullmatch(p.stem):
            raise ValueError(f"Article id must match filename: {p.name}")
        if not text(post.get("author")) or not text(post.get("destination")) or not text(title_for(post,"pt")):
            raise ValueError(f"{p.name}: missing author, destination or title")
        date.fromisoformat(post["date"])
        slug = SLUG.get(p.stem,p.stem)
        if slug in seen:
            raise ValueError(f"Duplicate public guide slug: {slug}")
        seen.add(slug)
        variants[p.stem] = languages(post)
        posts[p.stem] = post
    if not posts:
        raise ValueError("No guides found")
    routes = {id:{lang:full_path(id,lang) for lang in langs} for id,langs in variants.items()}
    old_index = json.loads((src/"posts/index.json").read_text(encoding="utf-8"))
    order = [x["id"] for x in old_index if x["id"] in posts] + sorted(set(posts) - {x["id"] for x in old_index},
                                                                 key=lambda x:(posts[x]["date"],x),reverse=True)
    order = list(dict.fromkeys(order))
    lookup = {x["id"]:x for x in old_index}
    cards = []
    entries = []
    pages = []
    template = (src/"post.html").read_text(encoding="utf-8")
    for id in order:
        post = posts[id]
        image = optimize(root,out,post.get("thumbnail"),cache)
        out_post = {**post,"thumbnail":image[0]}
        for lang in variants[id]:
            url = routes[id][lang]
            write(out / url.lstrip("/") / "index.html",static_page(template,post,lang,variants[id][lang],routes,image))
            pages.append((url,text(post.get("updated_at"))[:10] or post["date"]))
        for lang in LANGS:
            out_post["title" if lang=="en" else f"title_{lang}"] = title_for(post,lang) if lang in variants[id] else title_for(post,"pt")
            if lang in variants[id]:
                out_post["excerpt" if lang=="en" else f"excerpt_{lang}"] = description(post,lang,variants[id][lang])
        write_json(forum/"posts"/(id+".json"),out_post)
        entries.append({**lookup.get(id,{}),**{k:out_post[k] for k in FIELDS if k in out_post},"id":id})
        title = title_for(post,"pt")
        cards.append(f'<a class="post-card" href="{routes[id]["pt"]}"><div class="post-card-image-wrapper">'
                     f'<img class="post-card-image" src="{image[0]}" alt="" loading="lazy" decoding="async" width="{image[1]}" height="{image[2]}"></div>'
                     f'<div class="post-card-content"><h3 class="post-card-title">{esc(title)}</h3>'
                     f'<p class="post-card-excerpt">{esc(description(post,"pt",variants[id]["pt"]))}</p></div></a>')
    write_json(forum/"posts/index.json",entries)
    route_script = f'<script id="forum-guide-routes" type="application/json">{json_script(routes)}</script>'
    index = (src/"index.html").read_text(encoding="utf-8")
    index = replace_once(index,MARKER,route_script + f'\n<link rel="canonical" href="{ORIGIN}/forum/">')
    index = replace_once(index,'<div class="loading" data-translate="loading">Carregando posts...</div>', "")
    write(forum/"index.html",replace_once(index,"<!-- FORUM_GENERATED_CARDS -->","\n".join(cards)))
    write(forum/"post.html",replace_once(template,MARKER,route_script+'\n<meta name="robots" content="noindex, follow">'))
    sitemap(root,out,pages)
    print(f"{len(posts)} guides, {len(pages)} language pages and {len(cache)} WebP covers")
    print(f"WebP covers: {sum(p.stat().st_size for p in (forum/'img/otimizadas').glob('*.webp')):,} bytes")
    print(f"Sample: {ORIGIN}/forum/guias/quioto/")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",required=True,type=Path)
    args=parser.parse_args()
    build(ROOT,args.out.resolve())
