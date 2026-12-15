# Development image for the FastAPI backend (hot reload; the source is bind-mounted by
# docker-compose.yml). Not a production image: see the roadmap (Phase 4) for the SaaS build.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# app/config.py resolves the project root as two levels above app/, so the backend lives at
# /app/backend and data/ + workspaces/ are mounted at /app/data and /app/workspaces.
WORKDIR /app/backend

COPY requirements.lock ./
RUN pip install -r requirements.lock

COPY . .

EXPOSE 8765
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765", "--reload", "--reload-dir", "app"]
