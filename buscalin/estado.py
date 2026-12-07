"""Recuerda qué ofertas ya se notificaron para no repetirlas."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

DIAS_RETENCION = 30


class Estado:
    def __init__(self, ruta: Path):
        self.ruta = ruta
        data = json.loads(ruta.read_text("utf-8")) if ruta.exists() else {}
        self.vistos = data.get("vistos", {})  # id -> fecha ISO
        self.empresas_inicializadas = set(data.get("empresas_inicializadas", []))
        self.bloqueos_seguidos = int(data.get("bloqueos_seguidos", 0))

    def visto(self, job_id: str) -> bool:
        return job_id in self.vistos

    def marcar(self, job_id: str):
        self.vistos[job_id] = datetime.now(timezone.utc).isoformat()

    def guardar(self):
        limite = datetime.now(timezone.utc) - timedelta(days=DIAS_RETENCION)
        self.vistos = {
            k: v for k, v in self.vistos.items() if datetime.fromisoformat(v) > limite
        }
        self.ruta.parent.mkdir(parents=True, exist_ok=True)
        self.ruta.write_text(
            json.dumps(
                {
                    "vistos": self.vistos,
                    "empresas_inicializadas": sorted(self.empresas_inicializadas),
                    "bloqueos_seguidos": self.bloqueos_seguidos,
                },
                indent=1,
            ),
            "utf-8",
        )
