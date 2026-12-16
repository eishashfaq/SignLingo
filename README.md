# SignLingo

**Two-way Sign Language (SL) communication for Android**

SignLingo is a mobile application designed to reduce communication barriers between Sign Language (SL) users and people who do not sign. It combines text-to-sign video demonstrations with camera-based sign-to-text recognition, supported by user accounts, saved history, favourites, and offline-friendly data caching.

[![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)](https://github.com/eishashfaq/SignLingo)
[![Platform](https://img.shields.io/badge/platform-Android-green.svg)](https://github.com/eishashfaq/SignLingo)
[![Expo](https://img.shields.io/badge/Expo-SDK%2058-blueviolet.svg)](https://expo.dev/)
[![React Native](https://img.shields.io/badge/React%20Native-0.88.2-61dafb.svg)](https://reactnative.dev/)

## Table of Contents

- [Project Title](#project-title)
- [About the Project](#about-the-project)
- [Key Features](#key-features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [Application Architecture](#application-architecture)
- [Project Structure](#project-structure)
- [Installation and Setup](#installation-and-setup)
- [Running the Application](#running-the-application)
- [Backend Setup](#backend-setup)
- [Testing](#testing)
- [Privacy and Security](#privacy-and-security)
- [Application Information](#application-information)
- [Future Improvements](#future-improvements)
- [Author](#author)

## Project Title

**SignLingo** — a two-way communication app that translates between text and Sign Language (SL) demonstrations.

The current repository contains the Android-focused Expo/React Native client, a local native recognition module, and the FastAPI services that support authentication, user data, and application status endpoints.

## About the Project

SignLingo is built around a simple two-way communication idea:

- **Text to Sign:** a user types a word, and the app presents a matching sign demonstration video.
- **Sign to Text:** a user records a sign with the camera, and a local recognition module attempts to translate it into a text label.

The project focuses on isolated sign-word interaction rather than full continuous conversation translation. The Android app handles camera capture and on-device recognition where the native module is available, while the backend provides account management, favourites, history, and service status APIs.

## Key Features

- **Text-to-Sign translation** — enter text, choose from built-in suggestions, and view mapped sign demonstration videos.
- **Sign-to-Text recognition** — record a sign using the device camera and receive a recognised text label from the local recognition path.
- **Sign video demonstrations** — video playback with replay and progress controls, plus a clear error state and Retry action when a video cannot be loaded.
- **User registration and login** — create an account, sign in, restore sessions, refresh tokens, and sign out.
- **Forgot password** — request password-reset instructions, verify the reset token, and set a new password.
- **User profile and settings** — view profile details and activity statistics, edit the display name, access favourites, switch appearance mode, and log out.
- **Translation history** — record translation events and review them in the app.
- **Favourites** — save recognised or selected signs for quick access and remove them when no longer needed.
- **On-device recognition** — the Android native recognition module uses camera input with bundled model assets and processes recognition locally when included in a development or EAS build.
- **Offline-friendly behaviour** — history and favourites are cached locally first and queued for later synchronisation where supported; the daily sign video can also be cached. Server-backed refresh, authentication, and most demonstration video playback still require network access.

## Screenshots

The `docs/screenshots/` directory is not present in the repository. The filenames and captions below are suggested placeholders for documentation assets that can be added later; they are not links to existing images.

| # | Suggested filename | Caption |
|---:|---|---|
| 1 | `docs/screenshots/01-onboarding.png` | Onboarding introduction |
| 2 | `docs/screenshots/02-home.png` | Home dashboard and daily sign |
| 3 | `docs/screenshots/03-text-to-sign.png` | Text-to-Sign input screen |
| 4 | `docs/screenshots/04-sign-demonstration.png` | Sign demonstration video with playback controls |
| 5 | `docs/screenshots/05-video-error-retry.png` | Video load error and Retry state |
| 6 | `docs/screenshots/06-sign-to-text.png` | Camera-based Sign-to-Text capture |
| 7 | `docs/screenshots/07-recognition-result.png` | Recognition result and favourite action |
| 8 | `docs/screenshots/08-history.png` | Translation history |
| 9 | `docs/screenshots/09-favourites.png` | Saved favourite signs |
| 10 | `docs/screenshots/10-profile-settings.png` | Profile and settings screens |

## Technology Stack

### Mobile client

- **React Native** `0.88.2`
- **Expo SDK** `58`
- **React** `19.3.0`
- **React Navigation** bottom tabs and native stack
- **Expo modules** for camera, video, secure storage, file system, fonts, navigation bar, status bar, and Android build properties
- **JavaScript** for application screens and services
- **TypeScript** for the local native module source and shared type definitions
- **Android development tools** — Android SDK, Gradle, and a compatible JDK for local native builds or EAS Android builds

### Recognition

- **MediaPipe Tasks Vision** for landmark extraction
- **TensorFlow Lite** for bundled local model inference
- **Expo Modules Core / Kotlin** for the local Android native recognition module

### Backend and data

- **FastAPI** for the HTTP APIs
- **SQLAlchemy** and **Alembic** for database access and migrations
- **PostgreSQL** with **Psycopg** as the configured database backend
- **Argon2** and **PyJWT** for password hashing and token-based authentication
- **SMTP or Resend** as optional providers for password-reset email delivery
- **Public object storage** for sign demonstration videos, configured through a public environment variable

## Application Architecture

```mermaid
flowchart LR
    App[SignLingo Android app] --> Auth[Auth API]
    App --> Core[Core API]
    App --> Local[On-device SL recognition module]
    App --> Cache[(Device cache)]
    App --> Videos[(Sign video storage)]
    Local --> Camera[Camera and local models]
    Auth --> DB[(PostgreSQL)]
    Core --> DB
    Core --> Status[Translation and service status]
```

- **Frontend:** the Expo/React Native Android client provides the UI, camera flow, video playback, local caching, and navigation.
- **Backend:** separate FastAPI application entry points support authentication/profile APIs and a lightweight core API for favourites, history, and status endpoints. In the core deployment, server-side recognition is reported as unavailable.
- **Recognition module:** the Android native module performs local recognition using camera-derived landmarks and bundled model assets. It is not expected to be present in Expo Go and requires a development or EAS build that includes the native module.
- **Storage:** PostgreSQL stores account and user data, Expo Secure Store holds auth tokens on the device, local files cache user data where supported, and public object storage supplies sign demonstration videos.

## Project Structure

```text
SignLingo/
├── src/
│   ├── components/       # Reusable UI components
│   ├── config/           # API and video URL configuration
│   ├── context/          # Authentication and theme context
│   ├── data/             # Sign/video mapping data
│   ├── navigation/       # App navigation configuration
│   ├── screens/          # App screens
│   ├── services/         # API, cache, sync, and recognition services
│   └── utils/            # Validation and formatting helpers
├── modules/              # Local native SL recognition module
├── assets/               # App icons and video-related assets
├── backend/
│   ├── db_models/        # SQLAlchemy models
│   ├── migrations/       # Alembic migration scripts
│   ├── models/           # Backend data models
│   ├── routes/           # API routers
│   ├── schemas/          # Request and response schemas
│   ├── services/         # Auth, email, recognition, and translation services
│   ├── tests/            # Backend test runners
│   ├── main.py           # Full API application
│   ├── main_auth.py      # Authentication-only application
│   └── main_core.py      # Lightweight core application
├── scripts/              # Maintenance and video upload tooling
├── tests/                # Frontend integration and static test runners
├── App.js                # Root app component
├── app.json              # Expo application configuration
├── eas.json              # EAS build profiles
├── package.json          # Dependencies and npm scripts
└── README.md             # Project documentation
```

## Installation and Setup

### Prerequisites

- Git
- Node.js and npm
- Expo tooling through `npx`
- Android SDK and a compatible JDK for local Android builds
- Python 3.11 and `venv` for backend development
- PostgreSQL for backend development or integration testing
- An EAS account for cloud Android builds

### Clone and install

```bash
git clone https://github.com/eishashfaq/SignLingo.git
cd SignLingo
npm install
```

### Frontend environment configuration

The repository includes two public templates:

- `.env.example` — local/development template
- `.env.production.example` — production-build reference template

Create local files from the templates as needed:

```bash
cp .env.example .env
cp .env.production.example .env.production
```

Configure the following variable names with values appropriate to your environment:

- `EXPO_PUBLIC_API_ENV`
- `EXPO_PUBLIC_AUTH_API_BASE_URL`
- `EXPO_PUBLIC_MAIN_API_BASE_URL`
- `EXPO_PUBLIC_SIGN_VIDEO_BASE_URL`
- `EXPO_PUBLIC_API_BASE_URL` — optional legacy fallback for local development

All `EXPO_PUBLIC_*` values are bundled into the client app. Never place secrets, private keys, or private service credentials in these variables or in committed environment files.

## Running the Application

Start the Expo development server:

```bash
npx expo start
```

Build and run on a connected Android device or emulator with the local toolchain:

```bash
npm run android
```

Create an Android build with EAS:

```bash
npx eas-cli@latest build --profile preview --platform android
npx eas-cli@latest build --profile production --platform android
```

The on-device recognition module requires a native Android build that includes the module. Expo Go does not include that local native module.

## Backend Setup

Install backend dependencies from the `backend/` directory:

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

```bash
# macOS/Linux
source .venv/bin/activate

# Windows PowerShell
.\.venv\Scripts\activate
```

Install the dependency set you need:

```bash
pip install -r requirements.txt
```

For split deployments, lighter dependency files are also available:

```bash
pip install -r requirements.auth.txt
pip install -r requirements.core.txt
```

Use `backend/.env.example` as a checklist of supported variable names, then export values through your shell, deployment platform, or secret manager. Do not commit real environment files.

Core backend variables:

- `SIGNLINGO_ENV`
- `SIGNLINGO_DATABASE_URL`
- `SIGNLINGO_JWT_SECRET`
- `SIGNLINGO_ACCESS_TOKEN_EXPIRE_MINUTES`
- `SIGNLINGO_REFRESH_TOKEN_EXPIRE_DAYS`
- `SIGNLINGO_CORS_ORIGINS`
- `SIGNLINGO_DB_POOL_SIZE`
- `SIGNLINGO_DB_MAX_OVERFLOW`
- `SIGNLINGO_DB_POOL_TIMEOUT_SECONDS`
- `SIGNLINGO_DB_POOL_RECYCLE_SECONDS`

Optional password-reset email variables:

- `SIGNLINGO_EMAIL_PROVIDER`
- `SIGNLINGO_EMAIL_FROM`
- `SIGNLINGO_PASSWORD_RESET_EXPIRE_MINUTES`
- `SIGNLINGO_PASSWORD_RESET_URL_BASE`
- `SIGNLINGO_SMTP_HOST`
- `SIGNLINGO_SMTP_PORT`
- `SIGNLINGO_SMTP_USERNAME`
- `SIGNLINGO_SMTP_PASSWORD`
- `SIGNLINGO_SMTP_USE_TLS`
- `SIGNLINGO_SMTP_USE_SSL`
- `SIGNLINGO_RESEND_API_KEY`

Apply database migrations from `backend/`:

```bash
python -m alembic upgrade head
```

Run the full API locally:

```bash
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Run one split API application, depending on the entry point you deploy:

```bash
python -m uvicorn main_auth:app --host 0.0.0.0 --port 8000 --reload
python -m uvicorn main_core:app --host 0.0.0.0 --port 8000 --reload
```

The full API includes the recognition routes and requires the full dependency set and model assets. The core API is lightweight and reports recognition as unavailable in that deployment.

## Testing

### Frontend and static checks

Run from the repository root:

```bash
npm run lint
npx tsc --noEmit
python tests/run_frontend_integration.py
node tests/recognition_auth_test.cjs
```

`tests/run_frontend_integration.py` starts a temporary backend instance and then runs the frontend integration checks.

### Backend checks

Run from the repository root:

```bash
python backend/tests/run_api_tests.py
python backend/tests/run_core_api_tests.py
```

A live PostgreSQL integration suite is also available, but it is safety-guarded. It only runs after explicit opt-in with `SIGNLINGO_ALLOW_POSTGRES_TESTS` and a separate `SIGNLINGO_TEST_DATABASE_URL` pointing to a disposable local test database.

The repository also includes `.github/workflows/backend-validation.yml`, which runs backend compilation, dependency checks, and API tests on backend-related changes.

## Privacy and Security

- The app requests camera permission through `expo-camera` when Sign-to-Text capture is started; users can deny that permission.
- Recognition runs locally through the native module when it is present in the Android build. Recognition recordings are handled as temporary local files, with best-effort cleanup after processing or when the screen unmounts.
- Cached history records are sanitised so video data, frames, and file paths are not written into the local history cache.
- Auth access and refresh tokens are stored with Expo Secure Store. Password hashing uses Argon2, and API access uses JWT-based authentication.
- Backend secrets belong in environment variables or deployment secrets, never in `EXPO_PUBLIC_*` variables or committed files.
- Offline caching is limited to supported local data and the daily sign video. Network access is still required for authentication, server refresh, and most demonstration videos.

## Application Information

| Field | Value |
|---|---|
| Application name | SignLingo |
| Current version | 1.0.0 |
| Platform | Android |
| Repository | https://github.com/eishashfaq/SignLingo |

## Future Improvements

Planned enhancements include:

- A fully integrated Learning Section that exposes the existing screen scaffolding in the main navigation and completes structured Sign Language (SL) learning categories and levels.
- Expanded sign vocabulary and recognition capabilities.
- Improved offline functionality, including broader caching and synchronisation.
- Additional accessibility and usability enhancements.
- More guided camera framing and recognition confidence feedback.
- Deployment of a production server-side recognition service where needed.
- Broader video coverage and improved playback resilience.

## Author

**Eisha Ashfaq**

Project type: Individual Mobile Application Development Project
