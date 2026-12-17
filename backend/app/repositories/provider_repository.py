import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select

from app.core.errors import ServiceError
from app.core.process_lock import ProcessLock
from app.core.providers import PROVIDERS, CredentialSlot, ProviderId
from app.models.evaluation import EvaluationSettings
from app.models.release import Release
from app.models.organization import Organization, ProviderCredential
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
                # The installation key is created at first setup only. Never strand
                # existing credentials by silently generating a replacement.
                with self.read() as session:
                    if session.scalar(select(Organization.id).limit(1)) is not None:
                        raise ServiceError(503, "Restore the installation encryption key before saving credentials.")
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
    def store(session, org_id: str, provider: ProviderId, encrypted_key: str,
              slot: CredentialSlot = "primary") -> None:
        session.merge(ProviderCredential(org_id=org_id, provider=provider, slot=slot, encrypted_key=encrypted_key))
        session.flush()

    def roles(self, org_id: str, settings: dict) -> list[dict]:
        """Only role names and non-secret slot references leave the repository."""
        with self.read() as session:
            usage = {(provider, slot): set() for provider, slot in session.execute(
                select(ProviderCredential.provider, ProviderCredential.slot)
                .where(ProviderCredential.org_id == org_id).order_by(ProviderCredential.provider, ProviderCredential.slot))}
            defaults = session.get(EvaluationSettings, org_id).values
            usage[settings["provider"], "primary"].add("answers")
            usage[settings["embedding_provider"], settings["embedding_slot"]].add("embeddings")
            for role in ("generator", "judge"):
                pair = (defaults[role + "_provider"], "primary")
                if pair in usage:
                    usage[pair].add(role)
            snapshot = Release.settings
            for answer, embedding, slot in session.execute(select(
                    snapshot["provider"].as_string(), snapshot["embedding_profile"]["provider"].as_string(),
                    snapshot["embedding_slot"].as_string()).where(Release.org_id == org_id).distinct()):
                if (answer, "primary") in usage:
                    usage[answer, "primary"].add("release answers")
                if (embedding, slot) in usage:
                    usage[embedding, slot].add("release embeddings")
        return [dict(provider=provider, slot=slot, roles=sorted(roles))
                for (provider, slot), roles in usage.items()]

    def require(self, org_id: str, provider: ProviderId, slot: CredentialSlot = "primary") -> str:
        with self.read() as session:
            item = session.get(ProviderCredential, (org_id, provider, slot))
            if item is None or not item.encrypted_key:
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

    def options(self, org_id: str, provider: ProviderId, slot: CredentialSlot = "primary", **options) -> dict:
        return dict(api_key=self.require(org_id, provider, slot), base_url=PROVIDERS[provider].url, **options)
