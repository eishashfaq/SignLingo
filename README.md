---
title: SignLingo API
emoji: 🤟
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---
# SignLingo Backend

FastAPI backend for SignLingo. Provides authentication, user profile, favorites, history, and isolated ASL word recognition APIs.

## Required environment variables

Configure these as Space secrets:

- `SIGNLINGO_ENV=production`
- `SIGNLINGO_DATABASE_URL` - Neon PostgreSQL URL (`postgresql://...` or `postgresql+psycopg://...`)
- `SIGNLINGO_JWT_SECRET` - at least 32 characters
- `SIGNLINGO_CORS_ORIGINS` - optional; native mobile apps do not require browser CORS

Optional email password reset:

- `SIGNLINGO_EMAIL_PROVIDER` (`smtp` or `resend`)
- `SIGNLINGO_EMAIL_FROM`
- Provider-specific SMTP/Resend credentials

## Health check

`GET /health`
