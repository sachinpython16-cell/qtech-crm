import asyncio
from contextlib import asynccontextmanager
import logging
import os
from typing import Optional
import uvicorn
from fastapi import FastAPI, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.database import engine, get_db
from app.auth.routers import router as auth_router
from app.company.routers import router as company_router
from app.contact.routers import router as contact_router
from app.deal.routers import router as deal_router
from app.followup.routers import router as followup_router
from app.interaction.routers import router as interaction_router
from app.dashboard.routers import router as dashboard_router
from app.mail_settings.routers import mail_settings_router, email_templates_router
from app.outreach.routers import router as outreach_router
from app.outreach.apis import process_due_auto_followups_task

logger = logging.getLogger("uvicorn.error")


class EndpointFilter(logging.Filter):
    """
    Industry-standard log filter: suppresses noisy healthcheck access logs
    for successful HTTP 200 probes so logs remain focused on real application traffic.
    Non-200 responses (e.g. 500, 503 unready) are still logged for observability.
    """
    def __init__(self, excluded_paths: tuple = ("/health", "/ready")):
        super().__init__()
        self.excluded_paths = excluded_paths

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        for path in self.excluded_paths:
            if f"GET {path} HTTP" in message and " 200 " in message:
                return False
        return True


# Apply filter to uvicorn.access logger
logging.getLogger("uvicorn.access").addFilter(EndpointFilter())


def resolve_frontend_static_dir() -> Optional[str]:
    """Resolves the directory containing the compiled frontend static files."""
    candidates = [
        os.getenv("STATIC_DIR"),
        "/frontend_dist",
        os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static"),
        os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "..", "Frontend", "dist"),
    ]
    for path in candidates:
        if path and os.path.exists(path) and os.path.isdir(path):
            return os.path.abspath(path)
    return None


FRONTEND_STATIC_DIR = resolve_frontend_static_dir()


async def _auto_followup_scheduler_loop(interval_seconds: int = 30) -> None:
    """Periodically triggers due Template B follow-up emails for auto_on_read campaigns."""
    while True:
        try:
            await asyncio.to_thread(process_due_auto_followups_task)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Auto follow-up scheduler error: {exc}", exc_info=True)
        await asyncio.sleep(interval_seconds)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    FastAPI Lifespan Context Manager.
    Handles startup database verification, auto follow-up scheduler, and graceful shutdown.
    """
    # Startup
    logger.info(f"Starting {settings.PROJECT_NAME} in [{settings.ENVIRONMENT.upper()}] mode...")
    if FRONTEND_STATIC_DIR:
        logger.info(f"Serving Frontend static assets from: {FRONTEND_STATIC_DIR}")
    else:
        logger.warning("No Frontend static files directory found. API-only mode active.")

    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        logger.info(f"Database connection verified successfully for {settings.PROJECT_NAME}.")
    except Exception as exc:
        logger.error(f"Database startup check failed: {exc}")

    scheduler_task = asyncio.create_task(_auto_followup_scheduler_loop(interval_seconds=30))

    yield

    # Shutdown
    scheduler_task.cancel()
    try:
        await scheduler_task
    except asyncio.CancelledError:
        pass
    logger.info(f"Disposing database connection pool for {settings.PROJECT_NAME}...")
    engine.dispose()
    logger.info("Database pool disposed cleanly.")


app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="QtechCRM B2B Relationship & Client Management API",
    docs_url="/docs" if settings.ENABLE_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_DOCS else None,
    lifespan=lifespan,
)

# Production CORS Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers under /api/v1
app.include_router(auth_router, prefix="/api/v1")
app.include_router(company_router, prefix="/api/v1")
app.include_router(contact_router, prefix="/api/v1")
app.include_router(deal_router, prefix="/api/v1")
app.include_router(followup_router, prefix="/api/v1")
app.include_router(interaction_router, prefix="/api/v1")
app.include_router(dashboard_router, prefix="/api/v1")
app.include_router(mail_settings_router, prefix="/api/v1")
app.include_router(email_templates_router, prefix="/api/v1")
app.include_router(outreach_router, prefix="/api/v1")

# Mount static assets directory if available
if FRONTEND_STATIC_DIR:
    assets_dir = os.path.join(FRONTEND_STATIC_DIR, "assets")
    if os.path.exists(assets_dir) and os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="static_assets")


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Global fallback exception handler to prevent leaking stack traces in production."""
    logger.error(f"Unhandled server error on {request.method} {request.url.path}: {exc}", exc_info=True)
    if settings.DEBUG:
        return JSONResponse(
            status_code=500,
            content={"detail": str(exc), "type": type(exc).__name__},
        )
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Please try again later."},
    )


@app.get("/health", tags=["Health"])
def health_check():
    """Liveness probe: verifies that the web service is responsive."""
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "environment": settings.ENVIRONMENT,
    }


@app.get("/ready", tags=["Health"])
def readiness_check(db: Session = Depends(get_db)):
    """Readiness probe: verifies that the database is connected and ready to serve traffic."""
    try:
        db.execute(text("SELECT 1"))
        return {
            "status": "ready",
            "service": settings.PROJECT_NAME,
            "database": "connected",
        }
    except Exception as exc:
        logger.error(f"Readiness check failed: {exc}")
        return JSONResponse(
            status_code=503,
            content={
                "status": "unready",
                "service": settings.PROJECT_NAME,
                "database": "unreachable",
            },
        )


@app.get("/api/info", tags=["Info"])
def api_info():
    """API metadata and status endpoint."""
    return {
        "message": f"Welcome to {settings.PROJECT_NAME} API",
        "environment": settings.ENVIRONMENT,
        "docs": "/docs" if settings.ENABLE_DOCS else "disabled",
        "health": "/health",
        "ready": "/ready",
    }


# ==============================================================================
# Single-Port Frontend SPA Catch-All & Static File Serving
# ==============================================================================
@app.get("/", include_in_schema=False)
async def serve_root():
    """Serves the Frontend SPA index.html on root, or API info fallback."""
    if FRONTEND_STATIC_DIR:
        index_file = os.path.join(FRONTEND_STATIC_DIR, "index.html")
        if os.path.isfile(index_file):
            return FileResponse(index_file, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})
    return api_info()


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa_or_file(full_path: str):
    """
    Catch-all router for React SPA client-side routing (HTML5 history mode)
    and root-level static assets (e.g. favicon, icons).
    """
    # Exclude API endpoints, documentation, and probes from the SPA fallback
    reserved_prefixes = ("api/", "docs", "redoc", "openapi.json", "health", "ready")
    if any(full_path == prefix or full_path.startswith(prefix) for prefix in reserved_prefixes):
        return JSONResponse(status_code=404, content={"detail": f"Endpoint /{full_path} not found."})

    if FRONTEND_STATIC_DIR:
        # Check if requested path is a safe static file inside FRONTEND_STATIC_DIR
        base_dir = os.path.realpath(FRONTEND_STATIC_DIR)
        target_file = os.path.realpath(os.path.join(base_dir, full_path))
        if os.path.commonpath([base_dir, target_file]) == base_dir and os.path.isfile(target_file):
            return FileResponse(target_file, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})

        # Fallback to index.html for React SPA client-side routes (e.g. /companies, /deals)
        index_file = os.path.join(base_dir, "index.html")
        if os.path.isfile(index_file):
            return FileResponse(index_file, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})

    return JSONResponse(
        status_code=404,
        content={"detail": "Frontend application build not found. Please build the frontend."},
    )


if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host=settings.HOST,
        port=settings.PORT,
        reload=settings.DEBUG,
        workers=1 if settings.DEBUG else settings.WORKERS,
    )
