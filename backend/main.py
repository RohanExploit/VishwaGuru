import os
import sys

# The server may be started from the repo root (uvicorn backend.main:app) or from
# inside backend/ (uvicorn main:app). Make "backend.*" importable either way.
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Query, Request, Depends, BackgroundTasks
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from pydantic import BaseModel
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import List
from datetime import datetime, timedelta, timezone
from PIL import Image

import json
import os
import shutil
import uuid
import asyncio
import logging
import time
import httpx

try:
    import magic
except Exception:  # libmagic missing on this host
    magic = None

from backend.cache import recent_issues_cache
from backend.database import engine, Base, SessionLocal, get_db, DATABASE_BACKEND
from backend import database as database_module
from backend.models import Issue
from backend.schemas import (
    IssueResponse, IssueCreateRequest, IssueCreateResponse, ChatRequest, ChatResponse,
    VoteRequest, VoteResponse, DetectionResponse, VisionAnalysisResponse,
    UrgencyAnalysisRequest, UrgencyAnalysisResponse, HealthResponse, MLStatusResponse,
    ResponsibilityMapResponse, SuccessResponse, StatsResponse, LeaderboardResponse, LeaderboardEntry, IssueCategory, IssueStatus,
    FollowerCreateRequest, FollowerResponse, BlockchainVerificationResponse
)
from backend.exceptions import EXCEPTION_HANDLERS
from backend.bot import application
from backend.ai_factory import create_all_ai_services
from backend.ai_service import (
    generate_action_plan, chat_with_civic_assistant,
    analyze_issue_image, analyze_issue_with_ai,
    VISION_MODEL, API_MODE
)
from backend.maharashtra_locator import (
    load_maharashtra_pincode_data,
    load_maharashtra_mla_data,
    find_constituency_by_pincode,
    find_mla_by_constituency
)
from backend.desk_ai import router as desk_ai_router
from backend.init_db import migrate_db
from backend.grievance_service import GrievanceService
from backend.pothole_detection import detect_potholes, validate_image_for_processing
from backend.garbage_detection import detect_garbage
from backend.local_ml_service import (
    detect_infrastructure_local,
    detect_flooding_local,
    detect_vandalism_local,
    get_detection_status
)
from backend.gemini_services import get_ai_services, initialize_ai_services
from backend.hf_api_service import (
    detect_illegal_parking_clip,
    detect_street_light_clip,
    detect_fire_clip,
    detect_stray_animal_clip,
    detect_blocked_road_clip,
    detect_tree_hazard_clip,
    detect_pest_clip,
    detect_severity_clip,
    detect_smart_scan_clip,
    generate_image_caption,
    analyze_urgency_text,
    detect_water_leak_clip,
    detect_accessibility_issue_clip,
    detect_crowd_density_clip,
    detect_waste_clip,
    detect_civic_eye_clip,
    detect_depth_map,
    transcribe_audio,
)

# Configure structured logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# File upload validation constants
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB
ALLOWED_MIME_TYPES = {
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/bmp',
    'image/tiff'
}

def _validate_uploaded_file_sync(file: UploadFile) -> None:
    """
    Synchronous validation logic to be run in a threadpool.
    """
    # Check file size
    file.file.seek(0, 2)  # Seek to end
    file_size = file.file.tell()
    file.file.seek(0)  # Reset to beginning
    
    if file_size > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413, 
            detail=f"File too large. Maximum size allowed is {MAX_FILE_SIZE // (1024*1024)}MB"
        )
    
    # Check MIME type from content using python-magic
    try:
        # Read first 1024 bytes for MIME detection
        file_content = file.file.read(1024)
        file.file.seek(0)  # Reset file pointer
        
        if magic is not None:
            detected_mime = magic.from_buffer(file_content, mime=True)
        else:
            # Fallback: let Pillow identify the format from the full stream
            with Image.open(file.file) as probe:
                detected_mime = Image.MIME.get(probe.format, 'application/octet-stream')
            file.file.seek(0)
        
        if detected_mime not in ALLOWED_MIME_TYPES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid file type. Only image files are allowed. Detected: {detected_mime}"
            )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error validating file {file.filename}: {e}")
        raise HTTPException(
            status_code=400,
            detail="Unable to validate file content. Please ensure it's a valid image file."
        )

async def validate_uploaded_file(file: UploadFile) -> None:
    """
    Validate uploaded file for security and safety (async wrapper).

    Args:
        file: The uploaded file to validate

    Raises:
        HTTPException: If validation fails
    """
    await run_in_threadpool(_validate_uploaded_file_sync, file)

# Create tables if they don't exist. A failure here must not stop the server from booting.
try:
    Base.metadata.create_all(bind=engine, checkfirst=True)
except Exception as e:
    logger.error(f"Could not create database tables at startup: {e}")

async def process_action_plan_background(issue_id: int, description: str, category: str, image_path: str):
    db = SessionLocal()
    try:
        # Generate Action Plan (AI)
        action_plan = await generate_action_plan(description, category, image_path)

        # Update issue in DB
        issue = db.query(Issue).filter(Issue.id == issue_id).first()
        if issue:
            issue.action_plan = action_plan
            db.commit()

            # Invalidate cache to ensure users get the updated action plan
            recent_issues_cache.invalidate()
    except Exception as e:
        logger.error(f"Background action plan generation failed for issue {issue_id}: {e}", exc_info=True)
    finally:
        db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Migrate DB
    try:
        migrate_db()
    except Exception as e:
        logger.error(f"Database migration failed: {e}")

    # Startup: Initialize Shared HTTP Client for external APIs (Connection Pooling)
    app.state.http_client = httpx.AsyncClient()
    logger.info("Shared HTTP Client initialized.")

    # Startup: Initialize AI services
    try:
        action_plan_service, chat_service, mla_summary_service = create_all_ai_services()

        initialize_ai_services(
            action_plan_service=action_plan_service,
            chat_service=chat_service,
            mla_summary_service=mla_summary_service
        )
        logger.info("AI services initialized successfully.")
    except Exception as e:
        # Keep serving: reports, maps and lookups work without AI
        logger.error(f"Error initializing AI services: {e}", exc_info=True)

    # Startup: Load static data to avoid first-request latency
    try:
        # These functions use lru_cache, so calling them once loads the data into memory
        load_maharashtra_pincode_data()
        load_maharashtra_mla_data()
        logger.info("Maharashtra data pre-loaded successfully.")
    except Exception as e:
        logger.error(f"Error pre-loading Maharashtra data: {e}")

    # Startup: Start Telegram Bot
    try:
        if application:
            await application.initialize()
            await application.updater.start_polling()
            await application.start()
            logger.info("Telegram bot started.")
    except Exception as e:
        logger.error(f"Error starting Telegram bot: {e}")
    
    yield
    
    # Shutdown: Close Shared HTTP Client
    await app.state.http_client.aclose()
    logger.info("Shared HTTP Client closed.")

    # Shutdown: Stop Telegram Bot
    try:
        if application:
            await application.updater.stop()
            await application.stop()
            await application.shutdown()
            logger.info("Telegram bot stopped.")
    except Exception as e:
        logger.error(f"Error stopping Telegram bot: {e}")

app = FastAPI(
    title="VishwaGuru Backend",
    description="AI-powered civic issue reporting and resolution platform",
    version="1.0.0",
    lifespan=lifespan
)

# Add centralized exception handlers
for exception_type, handler in EXCEPTION_HANDLERS.items():
    app.add_exception_handler(exception_type, handler)

# CORS Configuration - Security Enhanced
frontend_url = os.environ.get("FRONTEND_URL", "").strip()
if frontend_url and not frontend_url.startswith(("http://", "https://")):
    raise ValueError(f"FRONTEND_URL must be a valid HTTP/HTTPS URL. Got: {frontend_url}")

# Build allowed origins list
allowed_origins = [frontend_url] if frontend_url else []

# The public web app is hosted on GitHub Pages and Netlify; both call this API cross-origin.
for _default_origin in (
    "https://rohanexploit.github.io",
    "https://democraticgenz.me",   # custom domain GitHub Pages serves this account from
    "http://democraticgenz.me",    # until its HTTPS certificate is issued
    "https://fixmybharat.netlify.app",
    "https://vishwaguru.onrender.com",
    "https://vishwaguru-desk.onrender.com",  # the civic desk's free AI try-out
):
    if _default_origin not in allowed_origins:
        allowed_origins.append(_default_origin)

# Allow localhost origins for development
if os.environ.get("ENVIRONMENT", "").lower() != "production":
    # Add common development origins
    dev_origins = [
        "http://localhost:3000",  # React default
        "http://localhost:5173",  # Vite default
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5173",
        "http://localhost:8080",  # Alternative dev port
    ]
    allowed_origins.extend(dev_origins)

for _origin in os.environ.get("CORS_ORIGINS", "").split(",") + [os.environ.get("RENDER_EXTERNAL_URL", "")]:
    _origin = _origin.strip().rstrip("/")
    if _origin.startswith(("http://", "https://")) and _origin not in allowed_origins:
        allowed_origins.append(_origin)

# Allow CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# Enable Gzip compression
app.add_middleware(GZipMiddleware, minimum_size=500)

app.include_router(desk_ai_router)

@app.get("/api", response_model=SuccessResponse)
def root():
    return SuccessResponse(
        message="VishwaGuru API is running",
        data={
            "service": "VishwaGuru API",
            "version": "1.0.0"
        }
    )

@app.get("/health", response_model=HealthResponse)
def health():
    # "sqlite-fallback" means DATABASE_URL is set but that database was unreachable at startup
    db_backend = DATABASE_BACKEND
    db_state = "connected"
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as e:
        logger.error(f"Health check: database unreachable: {e}")
        db_state = "unreachable"
    services = {
        "database": db_state,
        "database_backend": db_backend,
        "ai_services": "initialized",
    }
    if database_module.DATABASE_FALLBACK_REASON:
        # Error class only (e.g. OperationalError); never the URL or password
        services["database_fallback_reason"] = database_module.DATABASE_FALLBACK_REASON
    return HealthResponse(
        status="healthy" if db_state == "connected" else "degraded",
        timestamp=datetime.now(timezone.utc),
        version="1.0.0",
        services=services,
    )

@app.get("/api/ai-status")
async def ai_status(probe: bool = Query(False, description="Make one tiny real call to the AI provider")):
    """Which AI backend is configured and, with ?probe=true, whether it actually answers."""
    info = {"mode": API_MODE, "model": VISION_MODEL if API_MODE != "none" else None}
    if probe and API_MODE == "gemini":
        from backend.gemini_rest import gemini_generate_with_model, GeminiError
        try:
            reply, answered_by = await gemini_generate_with_model("Reply with the single word: ok")
            info.update(working=True, reply=reply[:40], answered_by=answered_by)
        except GeminiError as e:
            info.update(working=False, error=str(e), status_code=e.status_code)
    return info


@app.get("/api/ml-status", response_model=MLStatusResponse)
async def ml_status():
    """
    Get the status of the ML detection service.
    Returns information about which backend is being used (local or HF API).
    """
    status = await get_detection_status()
    return MLStatusResponse(
        status="ok",
        models_loaded=status.get("models_loaded", []),
        memory_usage=status.get("memory_usage")
    )

def save_file_blocking(file_obj, path):
    with open(path, "wb") as buffer:
        shutil.copyfileobj(file_obj, buffer)

def save_issue_db(db: Session, issue: Issue):
    db.add(issue)
    db.commit()
    db.refresh(issue)
    return issue

_CATEGORY_LOOKUP = {
    "".join(ch for ch in cat.value.lower() if ch.isalnum()): cat.value for cat in IssueCategory
}


def normalize_issue_category(raw: str) -> str:
    """Accept 'road', 'Road', 'college_infra', 'College Infra'... and return the canonical value."""
    key = "".join(ch for ch in (raw or "").lower() if ch.isalnum())
    if key not in _CATEGORY_LOOKUP:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown category. Use one of: {', '.join(c.value for c in IssueCategory)}",
        )
    return _CATEGORY_LOOKUP[key]


@app.post("/api/issues", response_model=IssueCreateResponse, status_code=201)
async def create_issue(
    background_tasks: BackgroundTasks,
    description: str = Form(..., min_length=10, max_length=1000),
    category: str = Form(..., min_length=1, max_length=50),
    user_email: str = Form(None),
    latitude: float = Form(None, ge=-90, le=90),
    longitude: float = Form(None, ge=-180, le=180),
    location: str = Form(None, max_length=200),
    image: UploadFile = File(None),
    db: Session = Depends(get_db)
):
    image_path = None
    category = normalize_issue_category(category)
    
    try:
        # Validate uploaded image if provided
        if image:
            await validate_uploaded_file(image)
        
        # Save image if provided
        if image:
            upload_dir = "data/uploads"
            os.makedirs(upload_dir, exist_ok=True)
            # Never trust the client file name: keep only a safe extension
            ext = os.path.splitext(os.path.basename(image.filename or ""))[1].lower()
            if ext not in {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff"}:
                ext = ".jpg"
            filename = f"{uuid.uuid4()}{ext}"
            image_path = os.path.join(upload_dir, filename)
            await run_in_threadpool(save_file_blocking, image.file, image_path)
    except HTTPException:
        # Re-raise HTTP exceptions (from validation)
        raise
    except OSError as e:
        logger.error(f"File I/O error while saving image: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to save uploaded file")
    except Exception as e:
        logger.error(f"Unexpected error during file processing: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

    try:
        # Save to DB
        new_issue = Issue(
            description=description,
            category=category,
            image_path=image_path,
            source="web",
            user_email=user_email,
            latitude=latitude,
            longitude=longitude,
            location=location,
            action_plan=None
        )

        # Offload blocking DB operations to threadpool
        await run_in_threadpool(save_issue_db, db, new_issue)
    except Exception as e:
        # Clean up uploaded file if DB save failed
        if image_path and os.path.exists(image_path):
            try:
                os.remove(image_path)
            except OSError:
                pass  # Ignore cleanup errors
        
        logger.error(f"Database error while creating issue: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to save issue to database")

    # Add background task for AI generation
    background_tasks.add_task(process_action_plan_background, new_issue.id, description, category, image_path)

    # Optimistic Cache Update
    try:
        current_cache = recent_issues_cache.get()
        if current_cache:
            # Create a dict representation of the new issue (similar to IssueResponse)
            new_issue_dict = IssueResponse(
                id=new_issue.id,
                category=new_issue.category,
                description=new_issue.description[:100] + "..." if len(new_issue.description) > 100 else new_issue.description,
                created_at=new_issue.created_at,
                image_path=new_issue.image_path,
                status=new_issue.status,
                upvotes=new_issue.upvotes if new_issue.upvotes is not None else 0,
                location=new_issue.location,
                latitude=new_issue.latitude,
                longitude=new_issue.longitude,
                action_plan=new_issue.action_plan
            ).model_dump(mode='json')

            # Prepend new issue to the list
            current_cache.insert(0, new_issue_dict)

            # Keep only last 10 (or matching the limit in get_recent_issues)
            if len(current_cache) > 10:
                current_cache.pop()

            recent_issues_cache.set(current_cache)
    except Exception as e:
        logger.error(f"Error updating cache optimistically: {e}")
        # Failure to update cache is not critical, don't fail the request

    return IssueCreateResponse(
        id=new_issue.id,
        message="Issue reported successfully. Action plan will be generated shortly.",
        action_plan=None
    )

@app.post("/api/issues/{issue_id}/vote", response_model=VoteResponse)
def upvote_issue(issue_id: int, db: Session = Depends(get_db)):
    issue = db.query(Issue).filter(Issue.id == issue_id).first()
    if not issue:
        raise HTTPException(status_code=404, detail="Issue not found")

    # Increment upvotes
    if issue.upvotes is None:
        issue.upvotes = 0
    issue.upvotes += 1

    db.commit()
    db.refresh(issue)

    return VoteResponse(
        id=issue.id,
        upvotes=issue.upvotes,
        message="Issue upvoted successfully"
    )

@lru_cache(maxsize=1)
def _load_responsibility_map():
    file_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "responsibility_map.json")
    with open(file_path, "r") as f:
        return json.load(f)

@app.get("/api/responsibility-map", response_model=ResponsibilityMapResponse)
def get_responsibility_map():
    """Get responsibility mapping data for civic authorities"""
    try:
        data = _load_responsibility_map()
        return ResponsibilityMapResponse(data=data)
    except FileNotFoundError:
        logger.error("Responsibility map file not found", exc_info=True)
        raise HTTPException(status_code=404, detail="Responsibility map data not found")
    except Exception as e:
        logger.error(f"Error loading responsibility map: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to load responsibility map")

@app.post("/api/analyze-urgency", response_model=UrgencyAnalysisResponse)
async def analyze_urgency_endpoint(request: Request, urgency_req: UrgencyAnalysisRequest):
    try:
        client = request.app.state.http_client
        result = await analyze_urgency_text(urgency_req.description, client=client)
        return UrgencyAnalysisResponse(
            urgency_level=result.get("urgency_level", "medium"),
            reasoning=result.get("reasoning", "Analysis completed"),
            recommended_actions=result.get("recommended_actions", [])
        )
    except Exception as e:
        logger.error(f"Urgency analysis error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Urgency analysis service temporarily unavailable")

@app.post("/api/chat", response_model=ChatResponse)
async def chat_endpoint(request: ChatRequest):
    try:
        response = await chat_with_civic_assistant(request.query)
        return ChatResponse(response=response)
    except Exception as e:
        logger.error(f"Chat service error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Chat service temporarily unavailable")


# ── NVIDIA NIM Vision Analysis ─────────────────────────────────────────────────

@app.post("/api/vision/analyze", response_model=VisionAnalysisResponse)
async def vision_analyze_endpoint(
    image: UploadFile = File(...),
    description: str = Form(""),
):
    """
    Analyze an uploaded image using NVIDIA NIM vision model
    (meta/llama-3.2-90b-vision-instruct).

    Detects civic issues, categorizes them, and assesses severity.
    Optionally accepts a text description for enhanced analysis.
    """
    if API_MODE == "none":
        raise HTTPException(
            status_code=503,
            detail="Vision analysis unavailable — no AI API key configured"
        )

    # Validate the uploaded file
    await validate_uploaded_file(image)

    # Save temporarily
    upload_dir = "data/uploads"
    os.makedirs(upload_dir, exist_ok=True)
    filename = f"{uuid.uuid4()}_{image.filename}"
    image_path = os.path.join(upload_dir, filename)

    try:
        await run_in_threadpool(save_file_blocking, image.file, image_path)

        if description.strip():
            # Combined text + image analysis
            result = await analyze_issue_with_ai(description, image_path)
            return VisionAnalysisResponse(
                description=result.get("category", "Unknown") + " issue detected",
                category=result.get("category", "Unknown"),
                severity=result.get("severity", "Medium"),
                authority=result.get("authority"),
                action_plan=result.get("action_plan"),
                model_used=VISION_MODEL or "fallback",
            )
        else:
            # Image-only analysis
            result = await analyze_issue_image(image_path)
            return VisionAnalysisResponse(
                description=result.get("description", "Could not analyze image"),
                category=result.get("category", "Unknown"),
                severity=result.get("severity", "Unknown"),
                authority=None,
                action_plan=None,
                model_used=VISION_MODEL or "fallback",
            )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Vision analysis error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Vision analysis failed")
    finally:
        # Clean up temp file
        try:
            if os.path.exists(image_path):
                os.remove(image_path)
        except OSError:
            pass


# Initialize GrievanceService for the endpoints
grievance_service = GrievanceService()

@app.post("/api/grievances/{grievance_id}/follow", response_model=FollowerResponse)
async def follow_grievance_endpoint(
    grievance_id: int,
    request: FollowerCreateRequest,
    db: Session = Depends(get_db)
):
    """
    Follow a grievance with blockchain-style integrity hash.
    Bolt Optimization: Uses O(1) in-memory cache for hash chaining.
    """
    follower = await run_in_threadpool(
        grievance_service.follow_grievance,
        grievance_id,
        request.user_email,
        db
    )
    if not follower:
        raise HTTPException(status_code=400, detail="Failed to follow grievance")
    return follower

@app.get("/api/follower/{follower_id}/blockchain-verify", response_model=BlockchainVerificationResponse)
async def verify_follower_endpoint(follower_id: int, db: Session = Depends(get_db)):
    """
    Verify the cryptographic integrity of a follower record.
    """
    result = await run_in_threadpool(
        grievance_service.verify_follower_integrity,
        follower_id,
        db
    )
    return result

@app.get("/api/issues/recent", response_model=List[IssueResponse])
def get_recent_issues(db: Session = Depends(get_db)):
    cached_data = recent_issues_cache.get()
    if cached_data:
        return JSONResponse(content=cached_data)

    # Fetch last 10 issues
    issues = db.query(Issue).order_by(Issue.created_at.desc()).limit(10).all()

    # Convert to Pydantic models for validation and serialization
    data = []
    for i in issues:
        data.append(IssueResponse(
            id=i.id,
            category=i.category,
            description=i.description[:100] + "..." if len(i.description) > 100 else i.description,
            created_at=i.created_at,
            image_path=i.image_path,
            status=i.status,
            upvotes=i.upvotes if i.upvotes is not None else 0,
            location=i.location,
            latitude=i.latitude,
            longitude=i.longitude,
            action_plan=i.action_plan
        ).model_dump(mode='json'))

    recent_issues_cache.set(data)
    return data

# FIXED: Standardized Detection Endpoints with Consistent Validation
@app.post("/api/detect-pothole", response_model=DetectionResponse)
async def detect_pothole_endpoint(image: UploadFile = File(...)):
    # Validate uploaded file
    await validate_uploaded_file(image)

    # Convert to PIL Image directly from file object to save memory
    try:
        pil_image = await run_in_threadpool(Image.open, image.file)
        # Validate image for processing
        await run_in_threadpool(validate_image_for_processing, pil_image)
    except HTTPException:
        raise  # Re-raise HTTP exceptions from validation
    except Exception as e:
        logger.error(f"Invalid image file for pothole detection: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Run detection (blocking, so run in threadpool)
    try:
        detections = await run_in_threadpool(detect_potholes, pil_image)
        return DetectionResponse(detections=detections)
    except Exception as e:
        logger.error(f"Pothole detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Pothole detection service temporarily unavailable")

@app.post("/api/detect-infrastructure", response_model=DetectionResponse)
async def detect_infrastructure_endpoint(request: Request, image: UploadFile = File(...)):
    # Validate uploaded file
    await validate_uploaded_file(image)

    # Convert to PIL Image directly from file object to save memory
    try:
        pil_image = await run_in_threadpool(Image.open, image.file)
        # Validate image for processing
        await run_in_threadpool(validate_image_for_processing, pil_image)
    except HTTPException:
        raise  # Re-raise HTTP exceptions from validation
    except Exception as e:
        logger.error(f"Invalid image file for infrastructure detection: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Run detection using unified service (local ML by default)
    try:
        # Use shared HTTP client from app state
        client = request.app.state.http_client
        detections = await detect_infrastructure_local(pil_image, client=client)
        return DetectionResponse(detections=detections)
    except Exception as e:
        logger.error(f"Infrastructure detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Infrastructure detection service temporarily unavailable")

# FIXED: Single flooding detection endpoint with proper async validation
@app.post("/api/detect-flooding", response_model=DetectionResponse)
async def detect_flooding_endpoint(request: Request, image: UploadFile = File(...)):
    # Validate uploaded file
    await validate_uploaded_file(image)
    
    # Convert to PIL Image directly from file object to save memory
    try:
        pil_image = await run_in_threadpool(Image.open, image.file)
        # Validate image for processing
        await run_in_threadpool(validate_image_for_processing, pil_image)
    except HTTPException:
        raise  # Re-raise HTTP exceptions from validation
    except Exception as e:
        logger.error(f"Invalid image file for flooding detection: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Run detection using unified service (local ML by default)
    try:
        # Use shared HTTP client from app state
        client = request.app.state.http_client
        detections = await detect_flooding_local(pil_image, client=client)
        return DetectionResponse(detections=detections)
    except Exception as e:
        logger.error(f"Flooding detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Flooding detection service temporarily unavailable")

@app.post("/api/detect-vandalism", response_model=DetectionResponse)
async def detect_vandalism_endpoint(request: Request, image: UploadFile = File(...)):
    # Validate uploaded file
    await validate_uploaded_file(image)
    
    # Convert to PIL Image directly from file object to save memory
    try:
        pil_image = await run_in_threadpool(Image.open, image.file)
        # Validate image for processing
        await run_in_threadpool(validate_image_for_processing, pil_image)
    except HTTPException:
        raise  # Re-raise HTTP exceptions from validation
    except Exception as e:
        logger.error(f"Invalid image file for vandalism detection: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Run detection using unified service (local ML by default)
    try:
        # Use shared HTTP client from app state
        client = request.app.state.http_client
        detections = await detect_vandalism_local(pil_image, client=client)
        return DetectionResponse(detections=detections)
    except Exception as e:
        logger.error(f"Vandalism detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Detection service temporarily unavailable")

@app.post("/api/detect-garbage", response_model=DetectionResponse)
async def detect_garbage_endpoint(image: UploadFile = File(...)):
    # Validate uploaded file
    await validate_uploaded_file(image)
    
    # Convert to PIL Image directly from file object to save memory
    try:
        pil_image = await run_in_threadpool(Image.open, image.file)
        # Validate image for processing
        await run_in_threadpool(validate_image_for_processing, pil_image)
    except HTTPException:
        raise  # Re-raise HTTP exceptions from validation
    except Exception as e:
        logger.error(f"Invalid image file for garbage detection: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    # Run detection (blocking, so run in threadpool)
    try:
        detections = await run_in_threadpool(detect_garbage, pil_image)
        return DetectionResponse(detections=detections)
    except Exception as e:
        logger.error(f"Garbage detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Detection service temporarily unavailable")

# External API Detection Endpoints (HuggingFace CLIP-based)
@app.post("/api/detect-illegal-parking")
async def detect_illegal_parking_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_illegal_parking_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Illegal parking detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-street-light")
async def detect_street_light_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_street_light_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Street light detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-fire")
async def detect_fire_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_fire_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Fire detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-stray-animal")
async def detect_stray_animal_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_stray_animal_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Stray animal detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-blocked-road")
async def detect_blocked_road_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_blocked_road_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Blocked road detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-tree-hazard")
async def detect_tree_hazard_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_tree_hazard_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Tree hazard detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-pest")
async def detect_pest_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        detections = await detect_pest_clip(image_bytes, client=client)
        return {"detections": detections}
    except Exception as e:
        logger.error(f"Pest detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-severity")
async def detect_severity_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        result = await detect_severity_clip(image_bytes, client=client)
        return result
    except Exception as e:
        logger.error(f"Severity detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/detect-smart-scan")
async def detect_smart_scan_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        result = await detect_smart_scan_clip(image_bytes, client=client)
        return result
    except Exception as e:
        logger.error(f"Smart scan detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/generate-description")
async def generate_description_endpoint(request: Request, image: UploadFile = File(...)):
    try:
        image_bytes = await image.read()
    except Exception as e:
        logger.error(f"Invalid image file: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail="Invalid image file")

    try:
        client = request.app.state.http_client
        description = await generate_image_caption(image_bytes, client=client)
        if not description:
            return {"description": "", "error": "Could not generate description"}
        return {"description": description}
    except Exception as e:
        logger.error(f"Description generation error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")

@app.get("/api/mh/rep-contacts")
async def get_maharashtra_rep_contacts(pincode: str = Query(..., min_length=6, max_length=6)):
    """
    Get MLA and representative contact information for Maharashtra by pincode.
    """
    # Validate pincode format
    if not pincode.isdigit():
        raise HTTPException(
            status_code=400,
            detail="Invalid pincode format. Must be 6 digits."
        )
    
    # Find constituency by pincode
    constituency_info = find_constituency_by_pincode(pincode)
    
    if not constituency_info:
        raise HTTPException(
            status_code=404,
            detail="Unknown pincode for Maharashtra MVP. Currently only supporting limited pincodes."
        )
    
    # Find MLA by constituency
    assembly_constituency = constituency_info.get("assembly_constituency")
    mla_info = None

    if assembly_constituency:
        mla_info = find_mla_by_constituency(assembly_constituency)
    
    # If explicit MLA lookup failed or wasn't possible, create a generic placeholder
    if not mla_info:
        mla_info = {
            "mla_name": "MLA Info Unavailable",
            "party": "N/A",
            "phone": "N/A",
            "email": "N/A",
            "twitter": "Not Available"
        }
        # If we have a district but no constituency, explain it
        if not assembly_constituency:
             constituency_info["assembly_constituency"] = "Unknown (District Found)"
    
    # Generate AI summary (optional)
    description = None
    try:
        # Only generate summary if we have a valid constituency and MLA
        if assembly_constituency and mla_info["mla_name"] != "MLA Info Unavailable":
            ai_services = get_ai_services()
            description = await ai_services.mla_summary_service.generate_mla_summary(
                district=constituency_info["district"],
                assembly_constituency=assembly_constituency,
                mla_name=mla_info["mla_name"]
            )
    except Exception as e:
        logger.error(f"Error generating MLA summary: {e}")
        # Continue without description
    
    # Build response
    response = {
        "pincode": pincode,
        "state": constituency_info["state"],
        "district": constituency_info["district"],
        "assembly_constituency": constituency_info["assembly_constituency"],
        "mla": {
            "name": mla_info["mla_name"],
            "party": mla_info["party"],
            "phone": mla_info["phone"],
            "email": mla_info["email"],
            "twitter": mla_info.get("twitter")
        },
        "grievance_links": {
            "central_cpgrams": "https://pgportal.gov.in/",
            "maharashtra_portal": "https://aaplesarkar.mahaonline.gov.in/en",
            "note": "MLA names are from the November 2024 election. A pincode can cover more than one constituency, so check yours."
        }
    }
    
    # Add description if generated
    if description:
        response["description"] = description
    elif mla_info["mla_name"] == "MLA Info Unavailable":
        response["description"] = f"We found that {pincode} belongs to {constituency_info['district']} district, but we don't have the specific MLA details for this exact pincode yet."

    return response

# Note: Frontend serving code removed for separate deployment
# The frontend will be deployed on Netlify and make API calls to this backend

# ── Endpoints the web app calls that had no backend route ─────────────────────

@app.get("/api/stats", response_model=StatsResponse)
def get_stats(db: Session = Depends(get_db)):
    total = db.query(func.count(Issue.id)).scalar() or 0
    resolved = db.query(func.count(Issue.id)).filter(Issue.status.in_(["resolved", "verified"])).scalar() or 0
    by_category = db.query(Issue.category, func.count(Issue.id)).group_by(Issue.category).all()
    return StatsResponse(
        total_issues=total,
        resolved_issues=resolved,
        pending_issues=total - resolved,
        issues_by_category={(cat or "unknown"): count for cat, count in by_category},
    )


def _mask_email(email: str) -> str:
    name, _, domain = email.partition("@")
    return f"{name[:2]}***@{domain}" if domain else f"{name[:2]}***"


@app.get("/api/leaderboard", response_model=LeaderboardResponse)
def get_leaderboard(limit: int = Query(10, ge=1, le=50), db: Session = Depends(get_db)):
    rows = (
        db.query(
            Issue.user_email,
            func.count(Issue.id).label("reports"),
            func.coalesce(func.sum(Issue.upvotes), 0).label("upvotes"),
        )
        .filter(Issue.user_email.isnot(None), Issue.user_email != "")
        .group_by(Issue.user_email)
        .order_by(func.count(Issue.id).desc(), func.coalesce(func.sum(Issue.upvotes), 0).desc())
        .limit(limit)
        .all()
    )
    return LeaderboardResponse(leaderboard=[
        LeaderboardEntry(user_email=_mask_email(email), reports_count=reports, total_upvotes=int(upvotes), rank=rank)
        for rank, (email, reports, upvotes) in enumerate(rows, start=1)
    ])


def _register_hf_image_endpoint(path: str, detector, wrap_detections: bool):
    async def endpoint(request: Request, image: UploadFile = File(...)):
        await validate_uploaded_file(image)
        image_bytes = await image.read()
        try:
            result = await detector(image_bytes, client=request.app.state.http_client)
        except Exception as e:
            logger.error(f"{path} error: {e}", exc_info=True)
            raise HTTPException(status_code=500, detail="Detection service temporarily unavailable")
        return {"detections": result} if wrap_detections else result

    endpoint.__name__ = "hf_" + path.rsplit("/", 1)[-1].replace("-", "_")
    app.post(path)(endpoint)


_register_hf_image_endpoint("/api/detect-water-leak", detect_water_leak_clip, True)
_register_hf_image_endpoint("/api/detect-accessibility", detect_accessibility_issue_clip, True)
_register_hf_image_endpoint("/api/detect-crowd", detect_crowd_density_clip, True)
_register_hf_image_endpoint("/api/detect-waste", detect_waste_clip, False)
_register_hf_image_endpoint("/api/detect-civic-eye", detect_civic_eye_clip, False)
_register_hf_image_endpoint("/api/analyze-depth", detect_depth_map, False)


@app.post("/api/transcribe-audio")
async def transcribe_audio_endpoint(request: Request, file: UploadFile = File(...)):
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")
    if len(audio_bytes) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="Audio file too large")
    text_out = await transcribe_audio(audio_bytes, client=request.app.state.http_client)
    return {"text": text_out}


# ── Serve the built web app from the same service (one URL, no CORS) ──────────

FRONTEND_DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "dist")

if os.path.isdir(FRONTEND_DIST):
    _dist_root = os.path.realpath(FRONTEND_DIST)

    if os.path.isdir(os.path.join(FRONTEND_DIST, "assets")):
        app.mount("/assets", StaticFiles(directory=os.path.join(FRONTEND_DIST, "assets")), name="assets")

    # Other agent sites read these from their own origin. They are public and hold no user data.
    _public_agent_files = {
        "agents/agent-manifest.json",
        "agents/vishwaguru_civic_desk.network.json",
        "agents/links.json",
        "agents/agent-mcp.json",
        "agents/.well-known/nsdeploy.json",
        "agents/.well-known/nsdeploy-agent.json",
    }

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = os.path.realpath(os.path.join(_dist_root, full_path))
        if full_path and candidate.startswith(_dist_root + os.sep) and os.path.isfile(candidate):
            headers = {"Access-Control-Allow-Origin": "*"} if full_path in _public_agent_files else None
            return FileResponse(candidate, headers=headers)
        # Client-side routes fall back to the app shell; never cache it
        return FileResponse(os.path.join(_dist_root, "index.html"), headers={"Cache-Control": "no-cache"})
else:
    logger.warning(f"Frontend build not found at {FRONTEND_DIST}; serving API only.")

    @app.get("/", include_in_schema=False)
    def api_only_root():
        return {"status": "ok", "service": "VishwaGuru API", "version": "1.0.0"}
