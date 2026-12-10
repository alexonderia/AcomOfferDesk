FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && apt-get install -y --no-install-recommends \
        curl \
        file \
        libmagic1 \
        clamav \
        clamav-daemon \
        clamav-freshclam \
    && rm -rf /var/lib/apt/lists/*

COPY file_guard/requirements.txt ./requirements.txt
RUN for attempt in 1 2 3 4 5; do \
        python -m pip install --no-cache-dir --timeout 120 --retries 10 --upgrade pip==26.3 \
        && python -m pip install --no-cache-dir --timeout 120 --retries 10 --resume-retries 10 -r requirements.txt && break; \
        [ "$attempt" -lt 5 ] || exit 1; \
    done

COPY file_guard/app ./app
COPY file_guard/docker-entrypoint.sh /app/docker-entrypoint.sh
COPY file_guard/clamd.conf /etc/clamav/clamd.conf
COPY file_guard/freshclam.conf /etc/clamav/freshclam.conf

# Strip CR so ClamAV/shell parse correctly even if files were checked out with CRLF on Windows.
RUN sed -i 's/\r$//' /app/docker-entrypoint.sh /etc/clamav/clamd.conf /etc/clamav/freshclam.conf \
    && chmod +x /app/docker-entrypoint.sh

CMD ["/app/docker-entrypoint.sh"]
