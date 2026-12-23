#!/usr/bin/env bash
# Render build: Python deps, then the React app that the API serves from frontend/dist.
set -o errexit

echo "Installing Python dependencies..."
pip install -r backend/requirements.txt

echo "Building frontend..."
# The API must still deploy if the web build breaks (it then serves API only).
if (cd frontend && npm ci --no-audit --no-fund && npm run build); then
  echo "Frontend built."
else
  echo "WARNING: frontend build failed; deploying API only." >&2
fi

echo "Build complete."
