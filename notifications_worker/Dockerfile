FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*

COPY notifications_worker/requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir --timeout 120 --retries 10 --upgrade pip==26.3 \
    && python -m pip install --no-cache-dir -r requirements.txt

COPY notifications_worker/app ./app
COPY shared ./shared

CMD ["python", "-m", "app.main"]
