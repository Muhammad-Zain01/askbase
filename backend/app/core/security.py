import base64
import hashlib
import hmac
import secrets

# scrypt parameters: about 16 MiB and tens of milliseconds per hash, which a login can afford and a guesser cannot.
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1
PASSWORD_MIN, PASSWORD_MAX = 10, 200


def digest_of(secret: str) -> str:
    """The stored form of a random secret (a response API key or a session token). These are long and random,
    so a plain SHA-256 is enough: it cannot be guessed back, and it lets a request be matched with one indexed lookup."""
    return hashlib.sha256(secret.encode()).hexdigest()


def new_secret(prefix: str = "") -> str:
    return prefix + secrets.token_urlsafe(32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P)
    return "$".join(["scrypt", str(SCRYPT_N), str(SCRYPT_R), str(SCRYPT_P),
                     base64.b64encode(salt).decode(), base64.b64encode(key).decode()])


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, key = stored.split("$")
        expected = base64.b64decode(key)
        actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                                dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return scheme == "scrypt" and hmac.compare_digest(actual, expected)


# Checked against when an email is unknown, so a sign-in takes as long for a stranger as for a member.
DECOY_HASH = hash_password(secrets.token_urlsafe(16))
