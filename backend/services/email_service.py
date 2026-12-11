from __future__ import annotations

import json
import smtplib
import urllib.error
import urllib.request
from email.message import EmailMessage
from typing import Optional, Protocol
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from config import (
    EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT,
    EMAIL_PROVIDER_NONE,
    EMAIL_PROVIDER_RESEND,
    EMAIL_PROVIDER_SMTP,
    EmailSettings,
    get_email_settings,
)


class EmailDeliveryNotConfigured(Exception):
    """Raised when password-reset email delivery is not configured."""


class EmailDeliveryError(Exception):
    """Raised when an email provider fails to deliver a password reset email."""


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

    def send_registration_otp_email(
        self,
        *,
        to_email: str,
        otp_code: str,
        expires_minutes: int,
    ) -> None:
        """Deliver a registration email-verification OTP."""


def _build_reset_link(
    reset_url_base: Optional[str],
    reset_token: str,
) -> Optional[str]:
    if not reset_url_base:
        return None

    base = reset_url_base.strip()
    if not base:
        return None

    parts = urlsplit(base)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    query["token"] = reset_token

    return urlunsplit(
        (
            parts.scheme,
            parts.netloc,
            parts.path,
            urlencode(query),
            parts.fragment,
        )
    )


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


def _build_registration_otp_body(*, otp_code: str, expires_minutes: int) -> str:
    return "\n".join(
        [
            "Welcome to SignLingo.",
            "",
            "Use this verification code to confirm your email address and complete your registration:",
            otp_code,
            "",
            f"This code expires in {expires_minutes} minutes and can only be used once.",
            "If you did not create a SignLingo account, you can ignore this email.",
        ]
    )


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
        self._send_message(message, purpose="password reset")

    def send_registration_otp_email(
        self,
        *,
        to_email: str,
        otp_code: str,
        expires_minutes: int,
    ) -> None:
        message = EmailMessage()
        message["Subject"] = "SignLingo Email Verification Code"
        message["From"] = self._settings.from_address
        message["To"] = to_email
        message.set_content(
            _build_registration_otp_body(otp_code=otp_code, expires_minutes=expires_minutes)
        )
        self._send_message(message, purpose="registration verification")

    def _send_message(self, message: EmailMessage, *, purpose: str) -> None:
        try:
            if self._settings.smtp_use_ssl:
                with smtplib.SMTP_SSL(
                    self._settings.smtp_host,
                    self._settings.smtp_port,
                    timeout=30,
                ) as server:
                    if self._settings.smtp_username and self._settings.smtp_password:
                        server.login(
                            self._settings.smtp_username,
                            self._settings.smtp_password,
                        )

                    server.send_message(message)

            else:
                with smtplib.SMTP(
                    self._settings.smtp_host,
                    self._settings.smtp_port,
                    timeout=30,
                ) as server:
                    server.ehlo()

                    if self._settings.smtp_use_tls:
                        server.starttls()
                        server.ehlo()

                    if self._settings.smtp_username and self._settings.smtp_password:
                        server.login(
                            self._settings.smtp_username,
                            self._settings.smtp_password,
                        )

                    server.send_message(message)

        except (smtplib.SMTPException, OSError) as exc:
            label = "password reset" if purpose == "password reset" else "registration verification"
            raise EmailDeliveryError(
                f"Failed to deliver {label} email via SMTP."
            ) from exc


class ResendEmailProvider:
    """Deliver password-reset emails via the Resend HTTP API."""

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
        self._send(
            to_email=to_email,
            subject="SignLingo Password Reset",
            body=_build_password_reset_body(
                reset_token=reset_token,
                expires_minutes=expires_minutes,
                reset_url_base=reset_url_base,
            ),
            purpose="password reset",
        )

    def send_registration_otp_email(
        self,
        *,
        to_email: str,
        otp_code: str,
        expires_minutes: int,
    ) -> None:
        self._send(
            to_email=to_email,
            subject="SignLingo Email Verification Code",
            body=_build_registration_otp_body(otp_code=otp_code, expires_minutes=expires_minutes),
            purpose="registration verification",
        )

    def _send(self, *, to_email: str, subject: str, body: str, purpose: str) -> None:
        if not self._settings.resend_api_key:
            raise EmailDeliveryNotConfigured("Resend API key is not configured.")

        if not self._settings.from_address:
            raise EmailDeliveryNotConfigured(
                "Email sender address is not configured for Resend."
            )

        payload = json.dumps(
            {
                "from": self._settings.from_address,
                "to": [to_email],
                "subject": subject,
                "text": body,
            }
        ).encode("utf-8")

        request = urllib.request.Request(
            "https://api.resend.com/emails",
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._settings.resend_api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                if response.status < 200 or response.status >= 300:
                    raise EmailDeliveryError(
                        f"Resend returned HTTP {response.status}."
                    )

        except urllib.error.HTTPError as exc:
            raise EmailDeliveryError(
                f"Resend returned HTTP {exc.code}."
            ) from exc

        except urllib.error.URLError as exc:
            raise EmailDeliveryError(
                f"Failed to deliver {purpose} email via Resend."
            ) from exc

        except EmailDeliveryError:
            raise

        except Exception as exc:
            raise EmailDeliveryError(
                f"Failed to deliver {purpose} email via Resend."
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

        # Preserve the original password-reset payload for backward compatibility
        # with the deployed Google Apps Script.
        payload = json.dumps(
            {
                "secret": self._settings.bridge_secret,
                "to_email": to_email,
                "reset_token": reset_token,
                "expires_minutes": expires_minutes,
                "reset_url_base": reset_url_base or "",
            }
        ).encode("utf-8")
        self._post(payload, purpose="password reset")

    def send_registration_otp_email(
        self,
        *,
        to_email: str,
        otp_code: str,
        expires_minutes: int,
    ) -> None:
        if not self._settings.apps_script_url:
            raise EmailDeliveryNotConfigured(
                "Google Apps Script URL is not configured."
            )

        if not self._settings.bridge_secret:
            raise EmailDeliveryNotConfigured(
                "Google Apps Script bridge secret is not configured."
            )

        # Backward-compatible extension: add purpose + OTP fields.
        # The deployed Apps Script must handle purpose='registration_otp'.
        payload = json.dumps(
            {
                "secret": self._settings.bridge_secret,
                "purpose": "registration_otp",
                "to_email": to_email,
                "otp_code": otp_code,
                "expires_minutes": expires_minutes,
            }
        ).encode("utf-8")
        self._post(payload, purpose="registration verification")

    def _post(self, payload: bytes, *, purpose: str) -> None:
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
            label = "password reset" if purpose == "password reset" else "registration verification"
            raise EmailDeliveryError(
                f"Failed to deliver {label} email through Google Apps Script."
            ) from exc


class DisabledEmailProvider:
    """Explicit placeholder used when email delivery is not configured."""

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: Optional[str] = None,
    ) -> None:
        raise EmailDeliveryNotConfigured(
            "No email provider is configured. Set SIGNLINGO_EMAIL_PROVIDER "
            "to 'smtp', 'resend', or 'google_apps_script'."
        )

    def send_registration_otp_email(
        self,
        *,
        to_email: str,
        otp_code: str,
        expires_minutes: int,
    ) -> None:
        raise EmailDeliveryNotConfigured(
            "Email delivery is not configured. Please contact support."
        )


def get_email_provider(
    settings: Optional[EmailSettings] = None,
) -> EmailProvider:
    """Return the configured email provider."""

    resolved = settings if settings is not None else get_email_settings()

    if resolved.provider == EMAIL_PROVIDER_NONE:
        # Preserve existing "not configured" behavior for callers that expect
        # the provider to raise on send; also keep a clear Disabled provider.
        return DisabledEmailProvider()

    if resolved.provider == EMAIL_PROVIDER_SMTP:
        return SmtpEmailProvider(resolved)

    if resolved.provider == EMAIL_PROVIDER_RESEND:
        return ResendEmailProvider(resolved)

    if resolved.provider == EMAIL_PROVIDER_GOOGLE_APPS_SCRIPT:
        return GoogleAppsScriptEmailProvider(resolved)

    raise EmailDeliveryNotConfigured(
        f"Unsupported email provider '{resolved.provider}'."
    )
