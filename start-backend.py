#!/usr/bin/env python3
"""
VishwaGuru Backend Startup Script
Handles environment validation and application startup.
"""

import os
import sys
import uvicorn
from pathlib import Path
from dotenv import load_dotenv

# Log lines contain emoji; a non-UTF-8 console (Windows cp1252) would crash on them.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# Load .env file from project root
load_dotenv(Path(__file__).parent / ".env")

# Add backend to Python path
backend_path = Path(__file__).parent / "backend"
sys.path.insert(0, str(backend_path))

def validate_environment():
    """Validate required environment variables"""
    # Nothing here is fatal: the app degrades feature by feature when a key is missing.
    required_vars = ["TELEGRAM_BOT_TOKEN"]
    missing_vars = []

    for var in required_vars:
        if not os.getenv(var):
            missing_vars.append(var)

    # Check for at least one AI API key
    if not os.getenv("NVIDIA_API_KEY") and not os.getenv("GEMINI_API_KEY"):
        missing_vars.append("NVIDIA_API_KEY or GEMINI_API_KEY")

    if missing_vars:
        print("❌ Missing required environment variables:")
        for var in missing_vars:
            print(f"   - {var}")
        print("\nPlease set these variables or create a .env file.")
        print("See backend/.env.example for reference.")
        # DO NOT return False here so that we don't abort Render deployment!
        print("⚠️ Warning: Continuing despite missing variables. Please configure these in Render Dashboard.")

    # Set defaults for optional variables
    if not os.getenv("DATABASE_URL"):
        os.environ["DATABASE_URL"] = "sqlite:///./data/issues.db"

    if not os.getenv("ENVIRONMENT"):
        os.environ["ENVIRONMENT"] = "production"

    if not os.getenv("DEBUG"):
        os.environ["DEBUG"] = "false"

    # Check for optional HF_TOKEN
    if not os.getenv("HF_TOKEN"):
        print("⚠️  HF_TOKEN is missing. AI features using Hugging Face will be disabled.")
    else:
        print("✅ HF_TOKEN found")

    print("✅ Environment validation passed (with warnings)")
    return True

def create_data_directory():
    """Create data directory for SQLite database"""
    data_dir = Path("data")
    data_dir.mkdir(exist_ok=True)
    print("✅ Data directory ready")

def main():
    """Main startup function"""
    print("🚀 Starting VishwaGuru Backend")

    if not validate_environment():
        sys.exit(1)

    create_data_directory()

    # Get port from environment or default to 8000
    port = int(os.getenv("PORT", "8000"))
    host = os.getenv("HOST", "0.0.0.0")

    print(f"📡 Starting server on {host}:{port}")

    # Start the server
    uvicorn.run(
        "backend.main:app",
        host=host,
        port=port,
        reload=False,  # Disable reload in production
        log_level="info"
    )

if __name__ == "__main__":
    main()
