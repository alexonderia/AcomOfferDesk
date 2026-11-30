from __future__ import annotations

from datetime import datetime
from html import escape

from app.infrastructure.email.email_message_payload import EmailMessagePayload
from app.infrastructure.email.email_templates.email_typography import build_email_font_head


REQUEST_REPLY_INSTRUCTIONS = (
    'Нажмите «Ответить» на это письмо и направьте ваше коммерческое предложение.\n'
    'Укажите стоимость, сроки поставки и условия оплаты. Прикрепите файл КП и другие необходимые документы.\n'
    'Сохраните тему письма с номером заявки и исходное письмо в цитате, чтобы ответ можно было связать с заявкой.'
)


def build_request_notification_email_payload(
    *,
    to_email: str,
    request_id: str,
    description: str | None,
    deadline_at: datetime,
    reply_token: str | None,
    attachment_warning: str | None = None,
) -> EmailMessagePayload:
    deadline_label = deadline_at.strftime("%d.%m.%Y %H:%M")
    request_description = description or "Описание не указано"
    warning_text = f"\n\nВнимание: {attachment_warning}" if attachment_warning else ""
    warning_html = (
        f'<p style="color:#b45309"><strong>Внимание:</strong> {escape(attachment_warning)}</p>'
        if attachment_warning else ""
    )
    footer_text = _reply_token_mail_footer_text(reply_token=reply_token) if reply_token else ""
    footer_html = _reply_token_mail_footer_html(reply_token=reply_token) if reply_token else ""
    instructions_html = escape(REQUEST_REPLY_INSTRUCTIONS).replace("\n", "<br/>")
    html = f'''<!DOCTYPE html>
<html lang="ru">
{build_email_font_head()}
<body style="margin:0;padding:0;background:#f6f8fb;font-family:'Alabuga Sans',sans-serif">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="padding:24px 12px;background:#f6f8fb">
    <tr><td align="center">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" style="width:100%;max-width:600px;background:white;border:1px solid #e6e8eb;border-radius:10px">
        <tr><td style="padding:24px 28px 8px;font-size:22px;font-weight:700;color:#111827">AcomOfferDesk</td></tr>
        <tr><td style="padding:0 28px 24px;font-size:16px;line-height:24px;color:#111827">
          <p>Поступила новая заявка <strong>№{escape(str(request_id))}</strong>.</p>
          <p><strong>Описание:</strong> <span style="white-space:pre-wrap">{escape(request_description)}</span><br/>
          <strong>Сбор откликов до:</strong> {deadline_label}</p>
          <p><strong>Как отправить ответ:</strong><br/>{instructions_html}</p>
          {warning_html}
        </td></tr>
        {footer_html}
      </table>
    </td></tr>
  </table>
</body></html>'''
    return EmailMessagePayload(
        to_email=to_email,
        subject=f"AcomOfferDesk — новая заявка №{request_id}",
        text_content=(
            "AcomOfferDesk\n\n"
            f"Поступила новая заявка №{request_id}.\n"
            f"Описание: {request_description}\n"
            f"Сбор откликов до: {deadline_label}\n\n"
            f"Как отправить ответ:\n{REQUEST_REPLY_INSTRUCTIONS}"
            f"{warning_text}{footer_text}\n"
        ),
        html_content=html,
        reply_token=reply_token,
    )


def _reply_token_mail_footer_text(*, reply_token: str) -> str:
    return (
        "\n\n---\n"
        "Ответ по почте: при ответе не удаляйте строку ниже целиком (можно оставить в цитате).\n"
        f"{reply_token}\n"
    )


def _reply_token_mail_footer_html(*, reply_token: str) -> str:
    return f'''
        <tr><td style="padding:16px 28px 24px;font-family:'Alabuga Sans',sans-serif;color:#374151;font-size:13px;line-height:20px;border-top:1px solid #e6e8eb">
          <strong>Ответ по почте:</strong> при ответе не удаляйте строку целиком (допустимо оставить в цитате).<br/>
          <span style="display:block;margin-top:8px;padding:10px 12px;background:#f3f4f6;border-radius:6px;word-break:break-all">{escape(reply_token)}</span>
        </td></tr>'''.rstrip()
