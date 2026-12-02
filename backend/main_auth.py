import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import get_backend_settings
from routes.auth import router as auth_router
from routes.users import router as users_router

logger = logging.getLogger(__name__)
settings = get_backend_settings()

app = FastAPI(
    title="SignLingo Auth API",
    description="Authentication-only backend API for the SignLingo sign language application.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_allow_origins),
    allow_credentials=settings.cors_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register authentication-related API routes only.
app.include_router(auth_router)
app.include_router(users_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to SignLingo Backend!",
        "status": "running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "SignLingo",
    }
