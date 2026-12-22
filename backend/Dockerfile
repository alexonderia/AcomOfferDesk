FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && apt-get install -y --no-install-recommends curl tesseract-ocr tesseract-ocr-rus tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /app/uploads

COPY backend/requirements.txt ./
RUN for attempt in 1 2 3 4 5; do \
        python -m pip install --no-cache-dir --timeout 120 --retries 10 --upgrade pip==26.3 \
        && python -m pip install --no-cache-dir --timeout 120 --retries 10 --resume-retries 10 -r requirements.txt && break; \
        [ "$attempt" -lt 5 ] || exit 1; \
    done

COPY backend/app ./app

CMD ["sh", "-c", "exec gunicorn --no-control-socket -k uvicorn_worker.UvicornWorker -w ${BACKEND_WORKERS:-1} -b 0.0.0.0:8000 app.main:app"]
