import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select

from app.core.errors import ServiceError
from app.core.process_lock import ProcessLock
from app.core.providers import PROVIDERS, ProviderId
from app.models.organization import ProviderCredential
from app.repositories.base import OrgRepository


class ProviderRepository(OrgRepository):
    """Keep reusable credentials encrypted separately from the local encryption key."""

    def __init__(self, engine, data_dir: Path):
        super().__init__(engine)
        self.key_path = data_dir / "provider-encryption.key"
        self.key_lock = ProcessLock(data_dir / "locks" / "provider-encryption.lock")

    def cipher(self, *, create: bool = False) -> Fernet:
        with self.key_lock:
            if create and not self.key_path.exists():
                with NamedTemporaryFile(dir=self.key_path.parent, delete=False) as key_file:
                    temporary = Path(key_file.name)
                    try:
                        key_file.write(Fernet.generate_key())
                        key_file.flush()
                        os.fsync(key_file.fileno())
                        os.replace(temporary, self.key_path)
                    finally:
                        temporary.unlink(missing_ok=True)
            try:
                return Fernet(self.key_path.read_bytes())
            except (OSError, ValueError) as exc:
                raise ServiceError(503, "The provider encryption key is unavailable.") from exc

    def encrypt(self, key: str) -> str:
        return self.cipher(create=True).encrypt(key.encode()).decode()

    @staticmethod
    def store(session, org_id: str, provider: ProviderId, encrypted_key: str):
        session.merge(ProviderCredential(org_id=org_id, provider=provider, encrypted_key=encrypted_key))

    def configured(self, org_id: str) -> list[ProviderId]:
        with self.read() as session:
            return list(session.scalars(select(ProviderCredential.provider).where(
                ProviderCredential.org_id == org_id).order_by(ProviderCredential.provider)))

    def require(self, org_id: str, provider: ProviderId) -> str:
        with self.read() as session:
            item = session.get(ProviderCredential, (org_id, provider))
            if item is None:
                name = PROVIDERS[provider].name
                raise ServiceError(503, f"Ask an admin to add the {name} API key for chat and embedding "
                                        "in organization Settings.")
            encrypted_key = item.encrypted_key
        return self.decrypt(encrypted_key)

    def decrypt(self, encrypted_key: str) -> str:
        try:
            return self.cipher().decrypt(encrypted_key.encode()).decode()
        except InvalidToken as exc:
            raise ServiceError(503, "The provider credential could not be decrypted.") from exc

    def options(self, org_id: str, provider: ProviderId, **options) -> dict:
        return dict(api_key=self.require(org_id, provider), base_url=PROVIDERS[provider].url, **options)
