import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import get_backend_settings
from routes.favorites import router as favorites_router
from routes.history import router as history_router
from routes.recognition_stub import router as recognition_stub_router
from services.translation_service import get_core_translation_status

logger = logging.getLogger(__name__)
settings = get_backend_settings()

app = FastAPI(
    title="SignLingo Core API",
    description=(
        "Lightweight core backend for SignLingo. Includes health, favorites, "
        "history, and non-ML translation status. Sign recognition is reported "
        "as unavailable until the ML service is deployed."
    ),
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_allow_origins),
    allow_credentials=settings.cors_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register lightweight core routes only. No auth/users routers (owned by the
# deployed Auth service) and no ML recognition pipeline.
app.include_router(favorites_router)
app.include_router(history_router)
app.include_router(recognition_stub_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to SignLingo Core API!",
        "status": "running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "SignLingo",
    }


@app.get("/translation/status", tags=["Translation"])
def translation_status():
    return {
        "service": "SignLingo Translation",
        "supported_features": [
            "Text to Sign",
            "Sign to Text",
        ],
        **get_core_translation_status(),
    }
