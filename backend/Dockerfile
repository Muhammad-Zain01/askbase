FROM node:24-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app/backend
COPY backend/requirements.txt .
# Slow networks: wait longer, retry, and keep finished downloads in a build cache that stays out of the image.
RUN --mount=type=cache,target=/root/.cache/pip pip install --timeout 120 --retries 10 -r requirements.txt
COPY backend/app ./app
COPY backend/main.py backend/alembic.ini ./
COPY backend/migrations ./migrations
COPY VERSION /app/VERSION
COPY --from=frontend /build/dist /app/frontend/dist
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
