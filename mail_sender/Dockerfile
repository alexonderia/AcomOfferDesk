FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*

COPY mail_sender/requirements.txt ./requirements.txt
RUN for attempt in 1 2 3 4 5; do \
        python -m pip install --no-cache-dir --timeout 120 --retries 10 --upgrade pip==26.3 \
        && python -m pip install --no-cache-dir --timeout 120 --retries 10 --resume-retries 10 -r requirements.txt && break; \
        [ "$attempt" -lt 5 ] || exit 1; \
    done

COPY mail_sender/*.py ./mail_sender/
COPY shared ./shared

CMD ["python", "-m", "mail_sender.main"]
