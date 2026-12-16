"""Общий лимит для процессов Uvicorn на одном сервере с локальным диском."""

from __future__ import annotations

import fcntl
import os
from contextlib import ExitStack, contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile


class Capacity:
    def __init__(self, directory: Path, default: int):
        if default < 0:
            raise ValueError("QUADSIM_MAX_SESSIONS must be non-negative")
        self.directory = directory
        self.default = default
        self.config = directory / "limit"

    @contextmanager
    def _locked(self):
        # Проверка лимита и захват места должны быть одной операцией.
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (self.directory / "guard").open("a") as guard:
            fcntl.flock(guard, fcntl.LOCK_EX)
            yield

    def _active(self) -> int:
        count = 0
        for path in self.directory.glob("slot-*"):
            with path.open() as slot:
                try:
                    fcntl.flock(slot, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    count += 1
                else:
                    # Закрытая вкладка или завершившийся процесс освободили блокировку.
                    path.unlink()
        return count

    def _limit(self) -> int:
        try:
            return int(self.config.read_text())
        except FileNotFoundError:
            return self.default

    def status(self, new_limit: int | None = None) -> dict[str, int]:
        with self._locked():
            if new_limit is not None:
                pending = self.directory / "limit.tmp"
                pending.write_text(f"{new_limit}\n")
                os.replace(pending, self.config)
            return {"limit": self._limit(), "active": self._active()}

    @contextmanager
    def session(self):
        # ОС также закрывает дескриптор при аварийном завершении воркера.
        with ExitStack() as lease:
            with self._locked():
                limit = self._limit()
                active = self._active()
                admitted = not limit or active < limit
                if admitted:
                    slot = lease.enter_context(
                        NamedTemporaryFile(dir=self.directory, prefix="slot-", delete=False)
                    )
                    fcntl.flock(slot, fcntl.LOCK_EX)
            yield admitted
