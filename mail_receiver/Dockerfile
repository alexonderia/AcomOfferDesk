FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY mail_receiver/*.py ./mail_receiver/
CMD ["python", "-m", "mail_receiver.main"]
