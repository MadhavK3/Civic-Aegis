# API image for ECS Fargate (AWS plan, section 2). Build from backend/:
#   docker build -t civic-aegis-api .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    AUTH_MODE=alb CORS_ALLOW_LOCALHOST=false SAVE_AI_MARKDOWN=false MQTT_ENABLED=false

WORKDIR /srv/backend
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --system --uid 10001 --home /srv/backend aegis

COPY main.py ./
COPY app ./app
COPY models ./models
RUN mkdir -p data && chown aegis data

USER aegis
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2)"
# Plain HTTP on 8000; the security group admits only the ALB. Add --ssl-keyfile/--ssl-certfile for TLS to the target.
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
