from dataclasses import dataclass, field


@dataclass(frozen=True)
class RequestEmailOverride:
    to_email: str
    subject: str
    body_text: str


@dataclass(frozen=True)
class RequestEmailOptions:
    excluded_emails: list[str] = field(default_factory=list)
    overrides: list[RequestEmailOverride] = field(default_factory=list)
