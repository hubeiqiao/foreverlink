"""Checks shared by the two desktop HTTP servers."""
from html.parser import HTMLParser
import re
from urllib.parse import urlsplit


class ImageSources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []
        self.policies = []

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == 'meta' and (fields.get('http-equiv') or '').lower() == 'content-security-policy':
            self.policies.append(fields['content'])
        if tag in ('img', 'source', 'image', 'link', 'video', 'input'):
            for key, value in attrs:
                if key in ('src', 'data-src', 'href', 'xlink:href', 'poster') and value:
                    self.sources.append(value)
                if key in ('srcset', 'imagesrcset') and value:
                    self.sources.extend(item.split()[0] for item in value.split(',') if item.strip())


def check_local_images(test, response, page):
    images = ImageSources()
    images.feed(page)
    policy = response.getheader('Content-Security-Policy')
    test.assertIsNotNone(policy)
    for value in [policy, *images.policies]:
        directive = re.search(r"(?:^|;)\s*img-src\s+([^;]+)", value)
        test.assertIsNotNone(directive)
        test.assertIn(set(directive[1].split()), [{"'self'", "data:"}, {"data:"}])
    images.sources.extend(re.findall(r"""url\(\s*["']?([^"')\s]+)""", page, re.I))
    for source in images.sources:
        url = urlsplit(source.replace('\\', '/'))
        test.assertFalse(url.netloc or url.scheme not in ('', 'data'), source[:100])
