from __future__ import annotations

import os
from pathlib import Path

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "공사내역서 재가공 시스템"
    database_url: str = os.getenv("DATABASE_URL", f"sqlite:///{Path(__file__).resolve().parent.parent / 'data' / 'app.db'}")
    # 비어 있으면 아래에서 무작위 키를 만들어 data 폴더에 보관 (공개된 고정 기본값 사용 안 함)
    secret_key: str = os.getenv("SECRET_KEY", "")
    access_token_minutes: int = int(os.getenv("ACCESS_TOKEN_MINUTES", "720"))
    storage_dir: Path = Path(os.getenv("STORAGE_DIR", str(Path(__file__).resolve().parent.parent / "data" / "files")))
    admin_username: str = os.getenv("ADMIN_USERNAME", "admin")
    # 비어 있으면 첫 실행 때 무작위 비밀번호를 만들어 로그에 한 번만 출력 (공용 기본 비밀번호 없음)
    admin_password: str = os.getenv("ADMIN_PASSWORD", "")
    cors_origins: str = os.getenv("CORS_ORIGINS", "*")
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "100"))

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()

_WEAK_SECRETS = {"", "change-me-in-production", "change-me-to-a-long-random-string"}
if settings.secret_key in _WEAK_SECRETS:
    import secrets as _secrets

    _key_file = settings.storage_dir.parent / ".secret_key"
    try:
        settings.secret_key = _key_file.read_text(encoding="utf-8").strip()
    except OSError:
        settings.secret_key = ""
    if len(settings.secret_key) < 32:
        settings.secret_key = _secrets.token_hex(32)
        try:
            _key_file.parent.mkdir(parents=True, exist_ok=True)
            _key_file.write_text(settings.secret_key, encoding="utf-8")
        except OSError:
            pass  # 저장 못 하면 재시작 시 로그인이 풀릴 뿐, 보안상 문제는 없음
# Railway/Heroku 식 postgres:// 보정
if settings.database_url.startswith("postgres://"):
    settings.database_url = settings.database_url.replace("postgres://", "postgresql://", 1)
# SQLAlchemy 2.1 은 postgresql:// 기본 드라이버가 psycopg(v3) 이므로 psycopg2 를 명시
if settings.database_url.startswith("postgresql://"):
    settings.database_url = settings.database_url.replace("postgresql://", "postgresql+psycopg2://", 1)
settings.storage_dir.mkdir(parents=True, exist_ok=True)
if settings.database_url.startswith("sqlite"):
    Path(settings.database_url.split("///")[-1]).parent.mkdir(parents=True, exist_ok=True)
