# 1. Build the web app (frontend/) into plain HTML, CSS and JavaScript.
FROM node:22-alpine AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

# 2. The API, which also serves those files.
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY --from=web /src/app/web ./app/web
RUN useradd --create-home appuser
USER appuser
EXPOSE 8000
# Hosts such as Render choose the port and pass it in as $PORT; 8000 is the local default.
# --proxy-headers: the host's load balancer handles HTTPS and forwards plain HTTP.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
