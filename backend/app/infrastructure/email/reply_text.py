"""Shared quote trimming for legacy and durable inbound mail paths."""
import re


def normalize_reply_text(raw_text: str) -> str:
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")

    quote_markers = (
        "-----original message-----",
        "-- original message --",
        "исходное сообщение",
        "от:",
        "from:",
    )

    cleaned: list[str] = []
    for line in lines:
        stripped = line.strip()
        lowered = stripped.lower()

        if lowered.startswith(">"):
            break
        if any(marker in lowered for marker in quote_markers):
            break
        if re.match(r"^on\s.+wrote:$", lowered):
            break
        if re.match(r"^в\s.+писал\(а\):$", lowered):
            break
        if re.match(r"^(пн|вт|ср|чт|пт|сб|вс),\s+\d{1,2}\s+[а-яё]{3,}\.?\s+\d{4}\s*г\.?\s*в\s*\d{1,2}:\d{2},?$", lowered):
            break
        if re.match(r"^(mon|tue|wed|thu|fri|sat|sun),\s+\w+\s+\d{1,2},?\s+\d{4}.*\d{1,2}:\d{2}.*$", lowered):
            break
        if re.search(r"<[^>]+@[^>]+>:$", stripped):
            break

        cleaned.append(line)

    normalized = "\n".join(cleaned)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()
