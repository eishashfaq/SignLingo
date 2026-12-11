
import os
from dataclasses import dataclass
from typing import Optional, Tuple
from urllib.parse import urlparse

ENVIRONMENT_VARIABLE = "SIGNLINGO_ENV"
CORS_ORIGINS_VARIABLE = "SIGNLINGO_CORS_ORIGINS"
DATABASE_URL_VARIABLE = "SIGNLINGO_DATABASE_URL"
DB_POOL_SIZE_VARIABLE = "SIGNLINGO_DB_POOL_SIZE"
DB_MAX_OVERFLOW_VARIABLE = "SIGNLINGO_DB_MAX_OVERFLOW"
DB_POOL_TIMEOUT_SECONDS_VARIABLE = "SIGNLINGO_DB_POOL_TIMEOUT_SECONDS"
DB_POOL_RECYCLE_SECONDS_VARIABLE = "SIGNLINGO_DB_POOL_RECYCLE_SECONDS"

DEVELOPMENT_ENVIRONMENT = "development"
PRODUCTION_ENVIRONMENT = "production"
VALID_ENVIRONMENTS = {DEVELOPMENT_ENVIRONMENT, PRODUCTION_ENVIRONMENT}

SUPPORTED_DATABASE_SCHEME = "postgresql+psycopg"
DEVELOPMENT_DATABASE_URL = (
    f"{SUPPORTED_DATABASE_SCHEME}://localhost/signlingo"
)

DEFAULT_DB_POOL_SIZE = 1
DEFAULT_DB_MAX_OVERFLOW = 1
DEFAULT_DB_POOL_TIMEOUT_SECONDS = 15
DEFAULT_DB_POOL_RECYCLE_SECONDS = 1800

JWT_SECRET_VARIABLE = "SIGNLINGO_JWT_SECRET"
ACCESS_TOKEN_EXPIRE_MINUTES_VARIABLE = "SIGNLINGO_ACCESS_TOKEN_EXPIRE_MINUTES"
REFRESH_TOKEN_EXPIRE_DAYS_VARIABLE = "SIGNLINGO_REFRESH_TOKEN_EXPIRE_DAYS"
JWT_ALGORITHM = "HS256"
JWT_ISSUER = "signlingo"
JWT_AUDIENCE = "signlingo-api"
MIN_JWT_SECRET_LENGTH = 32
DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES = 15
DEFAULT_REFRESH_TOKEN_EXPIRE_DAYS = 7
DEVELOPMENT_JWT_SECRET = "signlingo-development-only-insecure-secret-change-me"

REGISTRATION_OTP_SECRET_VARIABLE = "SIGNLINGO_REGISTRATION_OTP_SECRET"
REGISTRATION_OTP_EXPIRE_MINUTES_VARIABLE = "SIGNLINGO_REGISTRATION_OTP_EXPIRE_MINUTES"
REGISTRATION_OTP_RESEND_COOLDOWN_SECONDS_VARIABLE = "SIGNLINGO_REGISTRATION_OTP_RESEND_COOLDOWN_SECONDS"
REGISTRATION_OTP_MAX_ATTEMPTS_VARIABLE = "SIGNLINGO_REGISTRATION_OTP_MAX_ATTEMPTS"
DEFAULT_REGISTRATION_OTP_EXPIRE_MINUTES = 10
DEFAULT_REGISTRATION_OTP_RESEND_COOLDOWN_SECONDS = 60
DEFAULT_REGISTRATION_OTP_MAX_ATTEMPTS = 5

EMAIL_PROVIDER_VARIABLE = "SIGNLINGO_EMAIL_PROVIDER"
EMAIL_FROM_VARIABLE = "SIGNLINGO_EMAIL_FROM"
PASSWORD_RESET_EXPIRE_MINUTES_VARIABLE = "SIGNLINGO_PASSWORD_RESET_EXPIRE_MINUTES"
PASSWORD_RESET_URL_BASE_VARIABLE = "SIGNLINGO_PASSWORD_RESET_URL_BASE"

SMTP_HOST_VARIABLE = "SIGNLINGO_SMTP_HOST"
SMTP_PORT_VARIABLE = "SIGNLINGO_SMTP_PORT"
SMTP_USERNAME_VARIABLE = "SIGNLINGO_SMTP_USERNAME"
SMTP_PASSWORD_VARIABLE = "SIGNLINGO_SMTP_PASSWORD"
SMTP_USE_TLS_VARIABLE = "SIGNLINGO_SMTP_USE_TLS"
SMTP_USE_SSL_VARIABLE = "SIGNLINGO_SMTP_USE_SSL"

RESEND_API_KEY_VARIABLE = "SIGNLINGO_RESEND_API_KEY"

# Google Apps Script email bridge
APPS_SCRIPT_URL_VARIABLE = "SIGNLINGO_APPS_SCRIPT_URL"
BRIDGE_SECRET_VARIABLE = "SIGNLINGO_BRIDGE_SECRET"

EMAIL_PROVIDER_NONE = "none"
EMAIL_PROVIDER_SMTP = "smtp"
EMAIL_PROVIDER_RESEND = "resend"
EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT = "google_apps_script"

VALID_EMAIL_PROVIDERS = {
    EMAIL_PROVIDER_NONE,
    EMAIL_PROVIDER_SMTP,
    EMAIL_PROVIDER_RESEND,
    EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT,
}

DEFAULT_PASSWORD_RESET_EXPIRE_MINUTES = 30
DEFAULT_SMTP_PORT = 587

DEVELOPMENT_CORS_ORIGINS: Tuple[str, ...] = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
    "http://localhost:19000",
    "http://127.0.0.1:19000",
    "http://localhost:19006",
    "http://127.0.0.1:19006",
)


@dataclass(frozen=True)
class AuthSettings:
    jwt_secret: str
    jwt_algorithm: str
    jwt_issuer: str
    jwt_audience: str
    access_token_expire_minutes: int
    refresh_token_expire_days: int


@dataclass(frozen=True)
class EmailSettings:
    provider: str
    from_address: Optional[str]
    password_reset_expire_minutes: int
    password_reset_url_base: Optional[str]
    smtp_host: Optional[str]
    smtp_port: int
    smtp_username: Optional[str]
    smtp_password: Optional[str]
    smtp_use_tls: bool
    smtp_use_ssl: bool
    resend_api_key: Optional[str]
    apps_script_url: Optional[str]
    bridge_secret: Optional[str]


@dataclass(frozen=True)
class RegistrationOtpSettings:
    secret: str
    expire_minutes: int
    resend_cooldown_seconds: int
    max_attempts: int


@dataclass(frozen=True)
class DatabasePoolSettings:
    pool_size: int
    max_overflow: int
    pool_timeout_seconds: int
    pool_recycle_seconds: int


@dataclass(frozen=True)
class BackendSettings:
    environment: str
    cors_allow_origins: Tuple[str, ...]
    cors_allow_credentials: bool
    database_url: str
    db_pool: DatabasePoolSettings
    auth: AuthSettings
    email: EmailSettings


def _read_environment() -> str:
    raw_value = os.getenv(ENVIRONMENT_VARIABLE)

    if raw_value is None or not raw_value.strip():
        return DEVELOPMENT_ENVIRONMENT

    value = raw_value.strip().lower()

    if value not in VALID_ENVIRONMENTS:
        raise RuntimeError(
            f"Invalid {ENVIRONMENT_VARIABLE} value '{raw_value}'. "
            f"Expected '{DEVELOPMENT_ENVIRONMENT}' or '{PRODUCTION_ENVIRONMENT}'."
        )

    return value


def _split_origins(raw_value: Optional[str]) -> Tuple[str, ...]:
    if raw_value is None:
        return tuple()

    origins = []

    for item in raw_value.split(","):
        origin = item.strip()

        if origin:
            origins.append(origin)

    return tuple(origins)


def _normalize_origin(origin: str) -> str:
    if len(origin) > 1 and origin.endswith("/"):
        return origin[:-1]

    return origin


def _is_wildcard_origin(origin: str) -> bool:
    return origin == "*" or "*" in origin


def _validate_origin(origin: str, environment: str) -> str:
    normalized_origin = _normalize_origin(origin)

    if _is_wildcard_origin(normalized_origin):
        raise RuntimeError(
            "Wildcard CORS origins are not allowed because credentials are enabled. "
            f"Set {CORS_ORIGINS_VARIABLE} to explicit comma-separated origins."
        )

    parsed = urlparse(normalized_origin)

    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise RuntimeError(
            f"Invalid CORS origin '{origin}'. "
            "Expected an origin such as http://localhost:3000 "
            "or https://app.example.com."
        )

    if parsed.username is not None or parsed.password is not None:
        raise RuntimeError(
            f"Invalid CORS origin '{origin}'. Origins must not contain credentials."
        )

    if parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
        raise RuntimeError(
            f"Invalid CORS origin '{origin}'. Origins must not contain paths, "
            "query strings, or fragments."
        )

    hostname = parsed.hostname

    if not hostname:
        raise RuntimeError(f"Invalid CORS origin '{origin}'. Hostname is missing.")

    if environment == PRODUCTION_ENVIRONMENT:
        if hostname.lower() in {"localhost", "127.0.0.1", "::1"}:
            raise RuntimeError(
                f"Invalid production CORS origin '{origin}'. Localhost origins are "
                "not allowed in production."
            )

    return normalized_origin


def _normalize_database_url(raw_value: str) -> str:
    value = raw_value.strip()
    parsed = urlparse(value)
    scheme = parsed.scheme.lower()

    if scheme == "postgresql":
        value = f"{SUPPORTED_DATABASE_SCHEME}://{value.split('://', 1)[1]}"
        parsed = urlparse(value)
        scheme = parsed.scheme.lower()

    if scheme != SUPPORTED_DATABASE_SCHEME:
        raise RuntimeError(
            f"Invalid {DATABASE_URL_VARIABLE} scheme '{parsed.scheme}'. "
            "Use a PostgreSQL URL with the Psycopg 3 driver, for example "
            f"{SUPPORTED_DATABASE_SCHEME}://localhost/signlingo."
        )

    if not parsed.netloc:
        raise RuntimeError(
            f"Invalid {DATABASE_URL_VARIABLE} value. The database host is missing."
        )

    if not parsed.path or parsed.path == "/":
        raise RuntimeError(
            f"Invalid {DATABASE_URL_VARIABLE} value. The database name is missing."
        )

    return value


def _read_database_url(environment: str) -> str:
    raw_value = os.getenv(DATABASE_URL_VARIABLE)

    if raw_value is None or not raw_value.strip():
        if environment == PRODUCTION_ENVIRONMENT:
            raise RuntimeError(
                f"{DATABASE_URL_VARIABLE} is required when {ENVIRONMENT_VARIABLE}="
                f"'{PRODUCTION_ENVIRONMENT}'. Configure the PostgreSQL connection URL "
                "for the deployment environment."
            )

        return _normalize_database_url(DEVELOPMENT_DATABASE_URL)

    return _normalize_database_url(raw_value)


def get_database_url() -> str:
    """Return the validated PostgreSQL URL without loading unrelated settings."""
    return _read_database_url(_read_environment())


def get_database_pool_settings() -> DatabasePoolSettings:
    """Return validated database pool settings for small deployments."""

    return DatabasePoolSettings(
        pool_size=_read_positive_int(DB_POOL_SIZE_VARIABLE, DEFAULT_DB_POOL_SIZE),
        max_overflow=_read_non_negative_int(
            DB_MAX_OVERFLOW_VARIABLE,
            DEFAULT_DB_MAX_OVERFLOW,
        ),
        pool_timeout_seconds=_read_positive_int(
            DB_POOL_TIMEOUT_SECONDS_VARIABLE,
            DEFAULT_DB_POOL_TIMEOUT_SECONDS,
        ),
        pool_recycle_seconds=_read_positive_int(
            DB_POOL_RECYCLE_SECONDS_VARIABLE,
            DEFAULT_DB_POOL_RECYCLE_SECONDS,
        ),
    )


def _read_positive_int(variable_name: str, default: int) -> int:
    raw_value = os.getenv(variable_name)

    if raw_value is None or not raw_value.strip():
        return default

    try:
        value = int(raw_value.strip())
    except ValueError as exc:
        raise RuntimeError(
            f"{variable_name} must be a positive integer, got '{raw_value}'."
        ) from exc

    if value <= 0:
        raise RuntimeError(
            f"{variable_name} must be a positive integer, got '{raw_value}'."
        )

    return value


def _read_non_negative_int(variable_name: str, default: int) -> int:
    raw_value = os.getenv(variable_name)

    if raw_value is None or not raw_value.strip():
        return default

    try:
        value = int(raw_value.strip())
    except ValueError as exc:
        raise RuntimeError(
            f"{variable_name} must be a non-negative integer, got '{raw_value}'."
        ) from exc

    if value < 0:
        raise RuntimeError(
            f"{variable_name} must be a non-negative integer, got '{raw_value}'."
        )

    return value


def _read_jwt_secret(environment: str) -> str:
    raw_value = os.getenv(JWT_SECRET_VARIABLE)

    if raw_value is None or not raw_value.strip():
        if environment == PRODUCTION_ENVIRONMENT:
            raise RuntimeError(
                f"{JWT_SECRET_VARIABLE} is required when {ENVIRONMENT_VARIABLE}="
                f"'{PRODUCTION_ENVIRONMENT}'. Configure a secret of at least "
                f"{MIN_JWT_SECRET_LENGTH} characters."
            )
        return DEVELOPMENT_JWT_SECRET

    secret = raw_value.strip()

    if len(secret) < MIN_JWT_SECRET_LENGTH:
        raise RuntimeError(
            f"{JWT_SECRET_VARIABLE} must contain at least "
            f"{MIN_JWT_SECRET_LENGTH} characters."
        )

    if environment == PRODUCTION_ENVIRONMENT and secret == DEVELOPMENT_JWT_SECRET:
        raise RuntimeError(
            f"The development fallback {JWT_SECRET_VARIABLE} is not allowed in "
            f"{PRODUCTION_ENVIRONMENT}."
        )

    return secret


def get_auth_settings() -> AuthSettings:
    """Return validated JWT and token-expiry settings."""
    environment = _read_environment()

    return AuthSettings(
        jwt_secret=_read_jwt_secret(environment),
        jwt_algorithm=JWT_ALGORITHM,
        jwt_issuer=JWT_ISSUER,
        jwt_audience=JWT_AUDIENCE,
        access_token_expire_minutes=_read_positive_int(
            ACCESS_TOKEN_EXPIRE_MINUTES_VARIABLE,
            DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES,
        ),
        refresh_token_expire_days=_read_positive_int(
            REFRESH_TOKEN_EXPIRE_DAYS_VARIABLE,
            DEFAULT_REFRESH_TOKEN_EXPIRE_DAYS,
        ),
    )


def _read_optional_str(variable_name: str) -> Optional[str]:
    raw_value = os.getenv(variable_name)

    if raw_value is None or not raw_value.strip():
        return None

    return raw_value.strip()


def _read_bool(variable_name: str, default: bool) -> bool:
    raw_value = os.getenv(variable_name)

    if raw_value is None or not raw_value.strip():
        return default

    normalized = raw_value.strip().lower()

    if normalized in {"1", "true", "yes", "on"}:
        return True

    if normalized in {"0", "false", "no", "off"}:
        return False

    raise RuntimeError(
        f"{variable_name} must be a boolean ('true' or 'false'), got '{raw_value}'."
    )


def _read_registration_otp_secret() -> str:
    """Read/validate OTP secret only when OTP operations require it.

    This is intentionally separate from email/password-reset settings so missing
    OTP secret does not break existing password-reset email configuration.
    """
    environment = _read_environment()
    raw_value = os.getenv(REGISTRATION_OTP_SECRET_VARIABLE)

    if raw_value is None or not raw_value.strip():
        # Production must fail safely (no hardcoded/invented secret).
        # Development keeps a local-only fallback for convenience.
        if environment == PRODUCTION_ENVIRONMENT:
            raise RuntimeError(
                f"{REGISTRATION_OTP_SECRET_VARIABLE} is required when "
                f"{ENVIRONMENT_VARIABLE}='{PRODUCTION_ENVIRONMENT}'. "
                f"Set a secret of at least {MIN_JWT_SECRET_LENGTH} characters."
            )
        return DEVELOPMENT_JWT_SECRET

    secret = raw_value.strip()
    if len(secret) < MIN_JWT_SECRET_LENGTH:
        raise RuntimeError(
            f"{REGISTRATION_OTP_SECRET_VARIABLE} must contain at least "
            f"{MIN_JWT_SECRET_LENGTH} characters."
        )
    if environment == PRODUCTION_ENVIRONMENT and secret == DEVELOPMENT_JWT_SECRET:
        raise RuntimeError(
            f"The development fallback {REGISTRATION_OTP_SECRET_VARIABLE} is not "
            f"allowed in {PRODUCTION_ENVIRONMENT}."
        )
    return secret


def get_registration_otp_settings() -> RegistrationOtpSettings:
    """Return validated registration OTP settings.

    Loaded only for registration OTP generation/verification flows.
    """
    return RegistrationOtpSettings(
        secret=_read_registration_otp_secret(),
        expire_minutes=_read_positive_int(
            REGISTRATION_OTP_EXPIRE_MINUTES_VARIABLE,
            DEFAULT_REGISTRATION_OTP_EXPIRE_MINUTES,
        ),
        resend_cooldown_seconds=_read_positive_int(
            REGISTRATION_OTP_RESEND_COOLDOWN_SECONDS_VARIABLE,
            DEFAULT_REGISTRATION_OTP_RESEND_COOLDOWN_SECONDS,
        ),
        max_attempts=_read_positive_int(
            REGISTRATION_OTP_MAX_ATTEMPTS_VARIABLE,
            DEFAULT_REGISTRATION_OTP_MAX_ATTEMPTS,
        ),
    )


def get_email_settings() -> EmailSettings:
    """Return validated email-provider configuration for password resets."""

    raw_provider = _read_optional_str(EMAIL_PROVIDER_VARIABLE)
    provider = raw_provider.lower() if raw_provider else EMAIL_PROVIDER_NONE

    if provider not in VALID_EMAIL_PROVIDERS:
        valid = ", ".join(sorted(VALID_EMAIL_PROVIDERS))
        raise RuntimeError(
            f"Invalid {EMAIL_PROVIDER_VARIABLE} value '{raw_provider}'. "
            f"Expected one of: {valid}."
        )

    from_address = _read_optional_str(EMAIL_FROM_VARIABLE)

    reset_expire_minutes = _read_positive_int(
        PASSWORD_RESET_EXPIRE_MINUTES_VARIABLE,
        DEFAULT_PASSWORD_RESET_EXPIRE_MINUTES,
    )

    reset_url_base = _read_optional_str(PASSWORD_RESET_URL_BASE_VARIABLE)

    smtp_host = _read_optional_str(SMTP_HOST_VARIABLE)
    smtp_port = _read_positive_int(SMTP_PORT_VARIABLE, DEFAULT_SMTP_PORT)
    smtp_username = _read_optional_str(SMTP_USERNAME_VARIABLE)
    smtp_password = _read_optional_str(SMTP_PASSWORD_VARIABLE)
    smtp_use_tls = _read_bool(SMTP_USE_TLS_VARIABLE, True)
    smtp_use_ssl = _read_bool(SMTP_USE_SSL_VARIABLE, False)

    resend_api_key = _read_optional_str(RESEND_API_KEY_VARIABLE)

    apps_script_url = _read_optional_str(APPS_SCRIPT_URL_VARIABLE)
    bridge_secret = _read_optional_str(BRIDGE_SECRET_VARIABLE)

    if provider != EMAIL_PROVIDER_NONE and not from_address:
        raise RuntimeError(
            f"{EMAIL_FROM_VARIABLE} is required when {EMAIL_PROVIDER_VARIABLE}="
            f"'{provider}'."
        )

    if provider == EMAIL_PROVIDER_SMTP:
        if not smtp_host:
            raise RuntimeError(
                f"{SMTP_HOST_VARIABLE} is required when "
                f"{EMAIL_PROVIDER_VARIABLE}='smtp'."
            )

        if smtp_use_tls and smtp_use_ssl:
            raise RuntimeError(
                f"{SMTP_USE_TLS_VARIABLE} and {SMTP_USE_SSL_VARIABLE} "
                "cannot both be true."
            )

    if provider == EMAIL_PROVIDER_RESEND and not resend_api_key:
        raise RuntimeError(
            f"{RESEND_API_KEY_VARIABLE} is required when "
            f"{EMAIL_PROVIDER_VARIABLE}='resend'."
        )

    if provider == EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT:
        if not apps_script_url:
            raise RuntimeError(
                f"{APPS_SCRIPT_URL_VARIABLE} is required when "
                f"{EMAIL_PROVIDER_VARIABLE}='google_apps_script'."
            )

        if not bridge_secret:
            raise RuntimeError(
                f"{BRIDGE_SECRET_VARIABLE} is required when "
                f"{EMAIL_PROVIDER_VARIABLE}='google_apps_script'."
            )

        parsed_url = urlparse(apps_script_url)

        if (
            parsed_url.scheme != "https"
            or parsed_url.hostname != "script.google.com"
            or not parsed_url.path.startswith("/macros/s/")
        ):
            raise RuntimeError(
                f"{APPS_SCRIPT_URL_VARIABLE} must be a valid HTTPS "
                "Google Apps Script web app URL."
            )

    return EmailSettings(
        provider=provider,
        from_address=from_address,
        password_reset_expire_minutes=reset_expire_minutes,
        password_reset_url_base=reset_url_base,
        smtp_host=smtp_host,
        smtp_port=smtp_port,
        smtp_username=smtp_username,
        smtp_password=smtp_password,
        smtp_use_tls=smtp_use_tls,
        smtp_use_ssl=smtp_use_ssl,
        resend_api_key=resend_api_key,
        apps_script_url=apps_script_url,
        bridge_secret=bridge_secret,
    )


def get_backend_settings() -> BackendSettings:
    environment = _read_environment()
    database_url = get_database_url()
    auth = get_auth_settings()
    email = get_email_settings()
    db_pool = get_database_pool_settings()
    configured_origins = _split_origins(os.getenv(CORS_ORIGINS_VARIABLE))

    if configured_origins:
        origins = tuple(
            _validate_origin(origin, environment) for origin in configured_origins
        )
    elif environment == PRODUCTION_ENVIRONMENT:
        # Native Android clients do not require browser CORS permission.
        origins = ()
    else:
        origins = DEVELOPMENT_CORS_ORIGINS

    origins = tuple(dict.fromkeys(origins))

    return BackendSettings(
        environment=environment,
        cors_allow_origins=origins,
        cors_allow_credentials=bool(origins),
        database_url=database_url,
        db_pool=db_pool,
        auth=auth,
        email=email,
    )
