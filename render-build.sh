#!/usr/bin/env bash
# Render build: Python deps, then the React app that the API serves from frontend/dist.
set -o errexit

echo "Installing Python dependencies..."
pip install -r backend/requirements.txt

echo "Building frontend..."
cd frontend
npm ci --no-audit --no-fund
npm run build
cd ..

echo "Build complete."
