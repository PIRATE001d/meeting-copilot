"""Recording storage. `local` keeps files on disk; `s3` works with any S3-compatible service."""

import asyncio
import shutil
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings


class Storage(Protocol):
    async def put_file(self, key: str, src: Path) -> None: ...
    async def get_to_path(self, key: str, dest: Path) -> None: ...
    def local_path(self, key: str) -> Path | None: ...
    async def delete_prefix(self, prefix: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    def _p(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root.resolve() not in p.parents:
            raise ValueError("invalid storage key")
        return p

    async def put_file(self, key: str, src: Path) -> None:
        dest = self._p(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(shutil.copyfile, src, dest)

    async def get_to_path(self, key: str, dest: Path) -> None:
        await asyncio.to_thread(shutil.copyfile, self._p(key), dest)

    def local_path(self, key: str) -> Path | None:
        return self._p(key)

    async def delete_prefix(self, prefix: str) -> None:
        await asyncio.to_thread(shutil.rmtree, self._p(prefix), True)


class S3Storage:
    def __init__(self):
        import boto3

        s = get_settings()
        self.bucket = s.s3_bucket
        self.client = boto3.client(
            "s3", endpoint_url=s.s3_endpoint, aws_access_key_id=s.s3_access_key,
            aws_secret_access_key=s.s3_secret_key,
        )

    async def put_file(self, key: str, src: Path) -> None:
        await asyncio.to_thread(self.client.upload_file, str(src), self.bucket, key)

    async def get_to_path(self, key: str, dest: Path) -> None:
        await asyncio.to_thread(self.client.download_file, self.bucket, key, str(dest))

    def local_path(self, key: str) -> Path | None:
        return None

    async def delete_prefix(self, prefix: str) -> None:
        def _do():
            resp = self.client.list_objects_v2(Bucket=self.bucket, Prefix=prefix)
            for obj in resp.get("Contents", []):
                self.client.delete_object(Bucket=self.bucket, Key=obj["Key"])

        await asyncio.to_thread(_do)


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        s = get_settings()
        _storage = S3Storage() if s.storage_backend == "s3" else LocalStorage(s.storage_path)
    return _storage
