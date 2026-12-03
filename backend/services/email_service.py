
from __future__ import annotations

import json
import smtplib
import ssl
import urllib.error
import urllib.request
from email.message import EmailMessage
from typing import Optional, Protocol
from urllib.parse import quote

from config import (
    EMAIL_PROVIDER_NONE,
    EMAIL_PROVIDER_RESEND,
    EMAIL_PROVIDER_SMTP,
    EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT,
    EmailSettings,
    get_email_settings,
)


class EmailDeliveryNotConfigured(Exception):
    """Raised when no real email provider is configured."""


class EmailDeliveryError(Exception):
    """Raised when the configured email provider fails to deliver a message."""


class EmailProvider(Protocol):
    """Provider interface for sending transactional SignLingo emails."""

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: Optional[str] = None,
    ) -> None:
        """Deliver a password-reset email containing the single-use token."""


def _build_reset_link(
    reset_url_base: Optional[str],
    reset_token: str,
) -> Optional[str]:
    if not reset_url_base:
        return None

    separator = "&" if "?" in reset_url_base else "?"
    return f"{reset_url_base}{separator}token={quote(reset_token, safe='')}"


def _build_password_reset_body(
    *,
    reset_token: str,
    expires_minutes: int,
    reset_url_base: Optional[str],
) -> str:
    reset_link = _build_reset_link(reset_url_base, reset_token)

    lines = [
        "You requested a password reset for your SignLingo account.",
        "",
        f"Reset token: {reset_token}",
        f"This token expires in {expires_minutes} minutes and can only be used once.",
    ]

    if reset_link:
        lines.extend(["", f"Reset link: {reset_link}"])

    lines.extend(
        [
            "",
            "If you did not request a password reset, you can safely ignore this email.",
        ]
    )

    return "\n".join(lines)


class SmtpEmailProvider:
    """Deliver password-reset emails via an external SMTP server."""

    def __init__(self, settings: EmailSettings) -> None:
        self._settings = settings

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: Optional[str] = None,
    ) -> None:
        message = EmailMessage()
        message["Subject"] = "SignLingo Password Reset"
        message["From"] = self._settings.from_address
        message["To"] = to_email

        message.set_content(
            _build_password_reset_body(
                reset_token=reset_token,
                expires_minutes=expires_minutes,
                reset_url_base=reset_url_base,
            )
        )

        context = ssl.create_default_context()

        try:
            if self._settings.smtp_use_ssl:
                with smtplib.SMTP_SSL(
                    self._settings.smtp_host,
                    self._settings.smtp_port,
                    timeout=15,
                    context=context,
                ) as server:
                    if self._settings.smtp_username:
                        server.login(
                            self._settings.smtp_username,
                            self._settings.smtp_password or "",
                        )

                    server.send_message(message)

            else:
                with smtplib.SMTP(
                    self._settings.smtp_host,
                    self._settings.smtp_port,
                    timeout=15,
                ) as server:
                    if self._settings.smtp_use_tls:
                        server.starttls(context=context)

                    if self._settings.smtp_username:
                        server.login(
                            self._settings.smtp_username,
                            self._settings.smtp_password or "",
                        )

                    server.send_message(message)

        except Exception as exc:
            raise EmailDeliveryError(
                "Failed to deliver password reset email via SMTP."
            ) from exc


class ResendEmailProvider:
    """Deliver password-reset emails via the Resend HTTPS API."""

    RESEND_API_URL = "https://api.resend.com/emails"

    def __init__(self, settings: EmailSettings) -> None:
        self._settings = settings

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: Optional[str] = None,
    ) -> None:
        payload = json.dumps(
            {
                "from": self._settings.from_address,
                "to": [to_email],
                "subject": "SignLingo Password Reset",
                "text": _build_password_reset_body(
                    reset_token=reset_token,
                    expires_minutes=expires_minutes,
                    reset_url_base=reset_url_base,
                ),
            }
        ).encode("utf-8")

        request = urllib.request.Request(
            self.RESEND_API_URL,
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._settings.resend_api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                if response.status < 200 or response.status >= 300:
                    raise EmailDeliveryError(
                        f"Resend returned HTTP {response.status}."
                    )

        except urllib.error.URLError as exc:
            raise EmailDeliveryError(
                "Failed to deliver password reset email via Resend."
            ) from exc

        except EmailDeliveryError:
            raise

        except Exception as exc:
            raise EmailDeliveryError(
                "Failed to deliver password reset email via Resend."
            ) from exc


class GoogleAppsScriptEmailProvider:
    """Deliver password-reset emails through Google Apps Script and Gmail."""

    def __init__(self, settings: EmailSettings) -> None:
        self._settings = settings

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: Optional[str] = None,
    ) -> None:
        if not self._settings.apps_script_url:
            raise EmailDeliveryNotConfigured(
                "Google Apps Script URL is not configured."
            )

        if not self._settings.bridge_secret:
            raise EmailDeliveryNotConfigured(
                "Google Apps Script bridge secret is not configured."
            )

        payload = json.dumps(
            {
                "secret": self._settings.bridge_secret,
                "to_email": to_email,
                "reset_token": reset_token,
                "expires_minutes": expires_minutes,
                "reset_url_base": reset_url_base or "",
            }
        ).encode("utf-8")

        request = urllib.request.Request(
            self._settings.apps_script_url,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )

        try:
            # Apps Script may redirect its response to a Google-hosted URL.
            # urllib follows the redirect and reads the final response.
            with urllib.request.urlopen(request, timeout=30) as response:
                response_body = response.read().decode("utf-8")

                if response.status < 200 or response.status >= 300:
                    raise EmailDeliveryError(
                        f"Google Apps Script returned HTTP {response.status}."
                    )

            try:
                result = json.loads(response_body)
            except json.JSONDecodeError as exc:
                raise EmailDeliveryError(
                    "Google Apps Script returned an unexpected response. "
                    "Check the web app deployment and access settings."
                ) from exc

            if not isinstance(result, dict) or result.get("ok") is not True:
                raise EmailDeliveryError(
                    "Google Apps Script did not confirm email delivery."
                )

        except urllib.error.HTTPError as exc:
            raise EmailDeliveryError(
                f"Google Apps Script returned HTTP {exc.code}."
            ) from exc

        except urllib.error.URLError as exc:
            raise EmailDeliveryError(
                "Could not connect to the Google Apps Script email service."
            ) from exc

        except EmailDeliveryError:
            raise

        except Exception as exc:
            raise EmailDeliveryError(
                "Failed to deliver password reset email through Google Apps Script."
            ) from exc


def get_email_provider(
    settings: Optional[EmailSettings] = None,
) -> EmailProvider:
    """Return the configured email provider."""

    resolved = settings if settings is not None else get_email_settings()

    if resolved.provider == EMAIL_PROVIDER_NONE:
        raise EmailDeliveryNotConfigured(
            "No email provider is configured. Set SIGNLINGO_EMAIL_PROVIDER "
            "to 'smtp', 'resend', or 'google_apps_script'."
        )

    if resolved.provider == EMAIL_PROVIDER_SMTP:
        return SmtpEmailProvider(resolved)

    if resolved.provider == EMAIL_PROVIDER_RESEND:
        return ResendEmailProvider(resolved)

    if resolved.provider == EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT:
        return GoogleAppsScriptEmailProvider(resolved)

    raise EmailDeliveryNotConfigured(
        f"Unsupported email provider '{resolved.provider}'."
    )
