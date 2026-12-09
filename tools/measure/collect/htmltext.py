#!/usr/bin/env python3
"""Turn a saved HTML page into its visible text, with the page's links listed at the end.

From ILE Labs' earlier collector, unchanged.
Imported by fetch.py (which saves the text beside the HTML as a derived `.txt` file);
can also be run by hand:  python -I -X utf8 tools/measure/collect/htmltext.py <file.html> [base url]
Scripts, styles, SVG, templates and comments are dropped; block elements start new lines;
the <title> and meta descriptions come first; HTML entities are decoded.
"""
import html.parser
import re
import sys
import urllib.parse

SKIP = {"script", "style", "noscript", "svg", "template", "iframe", "head"}
BLOCK = {"p", "div", "br", "li", "ul", "ol", "tr", "td", "th", "table", "section", "article", "header",
         "footer", "nav", "main", "aside", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote",
         "dt", "dd", "dl", "figure", "figcaption", "form", "hr", "summary", "details"}


class _Text(html.parser.HTMLParser):
    def __init__(self, base):
        super().__init__(convert_charrefs=True)
        self.base, self.skip, self.parts = base, 0, []
        self.title, self.metas, self.links = "", [], []
        self._in_title, self._href, self._atext = False, None, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self._in_title = True
        elif tag == "meta":
            name = (a.get("name") or a.get("property") or "").lower()
            if name in ("description", "og:description", "og:title", "twitter:description") and a.get("content"):
                self.metas.append(f"{name}: {a['content'].strip()}")
        if tag in SKIP:
            self.skip += 1
        elif tag in BLOCK:
            self.parts.append("\n")
        if tag == "a" and a.get("href") and not self.skip:
            self._href, self._atext = urllib.parse.urljoin(self.base, a["href"].strip()), []

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag in SKIP and self.skip:
            self.skip -= 1
        elif tag in BLOCK:
            self.parts.append("\n")
        if tag == "a" and self._href:
            text = re.sub(r"\s+", " ", "".join(self._atext)).strip()
            self.links.append((text, self._href))
            self._href = None

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self.skip:
            return
        self.parts.append(data)
        if self._href is not None:
            self._atext.append(data)


def html_to_text(raw, base=""):
    p = _Text(base)
    p.feed(raw)
    p.close()
    body = "".join(p.parts)
    body = "\n".join(re.sub(r"[ \t\r\f\v ]+", " ", l).strip() for l in body.splitlines())
    body = re.sub(r"\n{3,}", "\n\n", body).strip()
    head = []
    if p.title.strip():
        head.append("title: " + re.sub(r"\s+", " ", p.title).strip())
    head += p.metas
    seen, links = set(), []
    for text, href in p.links:
        if href.startswith(("http://", "https://")) and (text, href) not in seen:
            seen.add((text, href))
            links.append(f"- {text or '(no text)'} -> {href}")
    out = "\n".join(head) + "\n\n" + body + "\n"
    if links:
        out += "\n## Links on this page\n\n" + "\n".join(links) + "\n"
    return out


def main():
    raw = open(sys.argv[1], encoding="utf-8", errors="replace").read()
    sys.stdout.write(html_to_text(raw, sys.argv[2] if len(sys.argv) > 2 else ""))


if __name__ == "__main__":
    main()
