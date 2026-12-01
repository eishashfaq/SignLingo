from __future__ import annotations

from functools import lru_cache

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from argon2.low_level import Type

# Argon2id with OWASP-aligned baseline parameters (64 MiB, 2 iterations).
_password_hasher = PasswordHasher(
    type=Type.ID,
    time_cost=2,
    memory_cost=64 * 1024,
    parallelism=2,
    hash_len=32,
    salt_len=16,
)


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except (InvalidHashError, VerificationError, VerifyMismatchError):
        return False


@lru_cache(maxsize=1)
def _dummy_password_hash() -> str:
    return hash_password("signlingo-dummy-password-never-matches")


def verify_dummy_password(password: str) -> None:
    """Spend comparable hashing time when an account does not exist."""

    verify_password(password, _dummy_password_hash())
