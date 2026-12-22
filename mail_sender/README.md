# Mail sender

`mail-sender` is the asynchronous email-delivery service for AcomOfferDesk.
It replaces the former `notifications_worker` service; stop that legacy container
before starting the new service. See the rollout notes in the notification contract.

It connects to RabbitMQ, binds the durable queue `notify.email` to exchange `app.events` with routing key `email.send`, and delivers messages through SMTP. Delivery results are published back as `email.delivery.succeeded` or `email.delivery.failed` events.

Mail settings, authentication interfaces and SMTP transport are shared with the backend in
`shared/mail`. `build_email_sender` constructs dependencies once per runtime and preserves serial
SMTP attempts while network I/O runs outside the event loop. Password authentication is the only
implemented mechanism. Adapter ownership and the future OAuth requirement are documented in
[the notification contract](../docs/development/notification-service.md#структура-почтовых-адаптеров).

## Runtime

```text
backend -> app.events / email.send -> notify.email -> mail-sender -> SMTP
                                              \-> email delivery result event
```

The worker does not handle in-app or WebSocket delivery; those remain backend responsibilities.

## Main files

```text
main.py             RabbitMQ connection and email queue binding
consumers.py        Email payload validation and dispatch
email_sender.py     SMTP delivery, deduplication, and cooldown
result_publisher.py Delivery-result publication
```

## Environment

- `BUSINESS_EMAIL_ENABLED` (falls back to `EMAIL_ENABLED` when omitted)
- `EMAIL_ENABLED` (legacy fallback; password mail remains controlled by backend separately)
- `RABBITMQ_URL`
- `SMTP_HOST`
- `SMTP_USERNAME` (falls back to `EMAIL_ADDRESS`)
- `SMTP_PORT`
- `SMTP_SECURITY`
- `EMAIL_ADDRESS`
- `EMAIL_APP_PASSWORD`
- `EMAIL_FROM_NAME`
- `EMAIL_DEDUP_TTL_SECONDS`
- `EMAIL_SPAM_COOLDOWN_SECONDS`

## Checks

From the repository root:

```powershell
$env:PYTHONPATH='backend'
.\.venv\Scripts\python.exe -c "import mail_sender.main; import mail_sender.consumers"
.\.venv\Scripts\python.exe -m pytest backend/tests/unit/test_notifications_worker_unit.py backend/tests/unit/test_mail_transport_boundaries_unit.py
```
