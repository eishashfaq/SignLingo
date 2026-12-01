
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import get_backend_settings
from routes.auth import router as auth_router
from routes.favorites import router as favorites_router
from routes.history import router as history_router
from routes.recognition import router as recognition_router
from routes.translation import router as translation_router
from routes.users import router as users_router

logger = logging.getLogger(__name__)
settings = get_backend_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    from services.model_service import initialize_default_service

    try:
        initialize_default_service()
        logger.info("SignLingo recognition model initialized during startup")
    except Exception:
        logger.exception("SignLingo recognition model failed to initialize during startup")
        raise

    yield


app = FastAPI(
    title="SignLingo API",
    description="Backend API for the SignLingo sign language application.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_allow_origins),
    allow_credentials=settings.cors_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routes
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(favorites_router)
app.include_router(history_router)
app.include_router(recognition_router)
app.include_router(translation_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to SignLingo Backend!",
        "status": "running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "SignLingo"
    }
