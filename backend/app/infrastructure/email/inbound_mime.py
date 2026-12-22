"""Parse MIME without executing HTML or reading external resources."""
from email.message import EmailMessage
from email.parser import BytesParser
from email.policy import default
from email.utils import parseaddr, parsedate_to_datetime
from html.parser import HTMLParser
from app.infrastructure.email.reply_text import normalize_reply_text


class TextFromHtml(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.skip += 1
        if tag in {"p", "div", "br", "tr", "li"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in {"script", "style"} and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def parse_mime(raw: bytes) -> EmailMessage:
    return BytesParser(policy=default).parsebytes(raw)


def message_metadata(message: EmailMessage) -> dict:
    try:
        received_at = parsedate_to_datetime(str(message.get("Date", "")))
    except (ValueError, TypeError, OverflowError):
        received_at = None
    headers = {}
    for name, value in message.items():
        headers.setdefault(name.lower(), []).append(str(value).replace("\x00", "\ufffd"))
    return dict(message_id=str(message.get("Message-ID", "")).replace("\x00", "\ufffd").strip() or None,
                sender_email=parseaddr(str(message.get("From", "")))[1].replace("\x00", "\ufffd").strip().lower(),
                subject=str(message.get("Subject", "")).replace("\x00", "\ufffd"), received_at=received_at, headers=headers)


def message_bodies(message: EmailMessage) -> tuple[str, str, str]:
    plain, html = [], []
    for part in message.walk():
        if part.get_content_disposition() == "attachment" or part.get_content_type() not in {"text/plain", "text/html"}:
            continue
        payload = part.get_payload(decode=True)
        if not payload:
            continue
        try:
            text = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
        except LookupError:
            text = payload.decode("utf-8", errors="replace")
        (plain if part.get_content_type() == "text/plain" else html).append(text.replace("\x00", "\ufffd"))
    body_text, body_html = "\n".join(plain), "\n".join(html)
    if body_text:
        readable = body_text
    else:
        parser = TextFromHtml()
        parser.feed(body_html)
        readable = "".join(parser.parts).strip()
    return body_text, body_html, normalize_reply_text(readable)
