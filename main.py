"""Buscalin: revisa ofertas nuevas y las manda a Telegram.

Uso:
    python main.py              # corrida normal
    python main.py --dry-run    # muestra lo que encontraría, no envía ni guarda
    python main.py --test-telegram
"""
import argparse
import logging
import os
import re
import sys
import unicodedata
from pathlib import Path

import yaml

from buscalin import fuentes
from buscalin.estado import Estado
from buscalin.ingles import evaluar_ingles
from buscalin.telegram import Telegram

RAIZ = Path(__file__).parent
AVISAR_TRAS_BLOQUEOS = 6  # corridas seguidas bloqueadas (~3 horas) antes de avisar
log = logging.getLogger("buscalin")


def cargar_env():
    """Carga variables desde .env (sin dependencias extra)."""
    env = RAIZ / ".env"
    if not env.exists():
        return
    for linea in env.read_text("utf-8").splitlines():
        linea = linea.strip()
        if linea and not linea.startswith("#") and "=" in linea:
            k, v = linea.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def normalizar(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return s.lower()


def contiene(texto: str, termino: str) -> bool:
    """Busca el término como palabra completa (así 'hr' no matchea 'three')."""
    return re.search(rf"\b{re.escape(normalizar(termino))}\b", texto) is not None


def pasa_filtros_texto(job, filtros: dict) -> bool:
    titulo = normalizar(job.title)
    texto = normalizar(f"{job.title} {job.company} {job.location}")
    incluir = filtros.get("titulo_incluye", [])
    excluir = filtros.get("excluir", [])
    empresas_ex = [normalizar(x) for x in filtros.get("empresas_excluidas", [])]
    if incluir and not any(contiene(titulo, p) for p in incluir):
        return False
    if any(contiene(texto, p) for p in excluir):
        return False
    if any(e and e in normalizar(job.company) for e in empresas_ex):
        return False
    return True


def en_zona(job, reglas) -> bool:
    if not reglas:
        return True
    loc = re.sub(r"^partido de ", "", normalizar(job.location).strip())
    generales = [normalizar(x) for x in reglas.get("generales", [])]
    zonas = [normalizar(x) for x in reglas.get("zonas", [])]
    return any(loc.startswith(g) for g in generales) or (
        "buenos aires" in loc and any(loc.startswith(z) for z in zonas)
    )


def ubicacion_ok(job, reglas) -> bool:
    """En zona permitida: siempre. Fuera de zona: solo si es remoto.
    Ubicaciones vagas (ej. solo "Provincia de Buenos Aires") pasan marcadas
    "zona a confirmar". Si la ubicación es solo el país y la modalidad no está
    clara, también pasa (mejor revisar una de más que perder una remota)."""
    if en_zona(job, reglas) or job.modalidad == "Remoto":
        return True
    reglas = reglas or {}
    loc = normalizar(job.location).strip()
    if loc in [normalizar(x) for x in reglas.get("a_confirmar", [])]:
        job.zona_a_confirmar = True
        return True
    pais = [normalizar(x) for x in reglas.get("solo_pais", [])]
    return job.modalidad == "" and loc in pais


def recolectar(cfg: dict, estado: Estado) -> list:
    ventana = int(cfg.get("ventana_minutos", 60)) * 60
    encontrados = []

    busquedas = cfg.get("linkedin", []) or []
    bloqueadas = 0
    for b in busquedas:
        res, bloqueado = fuentes.linkedin(b, ventana, cfg.get("max_paginas", 3))
        bloqueadas += bloqueado
        log.info("LinkedIn %r (%s): %d", b["keywords"], b.get("ubicacion", ""), len(res))
        encontrados += res
    # Cuenta corridas seguidas en las que LinkedIn bloqueó TODAS las búsquedas
    if busquedas and bloqueadas == len(busquedas):
        estado.bloqueos_seguidos += 1
        log.warning("LinkedIn bloqueó todas las búsquedas (%d corridas seguidas)",
                    estado.bloqueos_seguidos)
    else:
        estado.bloqueos_seguidos = 0

    # Para portales de empresas: la primera vez se marcan todas como vistas
    # (si no, llegarían todas las ofertas abiertas de golpe).
    for tipo, fn in (("greenhouse", fuentes.greenhouse), ("lever", fuentes.lever)):
        for empresa in cfg.get(tipo, []) or []:
            res = fn(empresa)
            clave = f"{tipo}:{empresa}"
            if clave not in estado.empresas_inicializadas:
                for j in res:
                    estado.marcar(j.id)
                estado.empresas_inicializadas.add(clave)
                log.info("%s inicializada (%d ofertas marcadas como vistas)", clave, len(res))
            encontrados += res

    # quitar duplicados entre búsquedas
    unicos = {}
    for j in encontrados:
        unicos.setdefault(j.id, j)
    return list(unicos.values())


def seleccionar(jobs: list, cfg: dict, estado: Estado) -> list:
    """Devuelve las ofertas a notificar. Marca como vistas las descartadas."""
    filtros = cfg.get("filtros", {})
    reglas_ubic = filtros.get("ubicacion")
    reglas_ingles = filtros.get("ingles") or {}
    elegidas = []
    for j in jobs:
        if estado.visto(j.id):
            continue
        if not pasa_filtros_texto(j, filtros):
            estado.marcar(j.id)
            continue
        descripcion = ""
        if j.source == "LinkedIn":
            j.modalidad, descripcion = fuentes.linkedin_detalle(j)
        if not ubicacion_ok(j, reglas_ubic):
            log.info("Descartada por ubicación/modalidad: %s | %s | %s",
                     j.title, j.location, j.modalidad or "modalidad desconocida")
            estado.marcar(j.id)
            continue
        if reglas_ingles.get("activo", True):
            ok, j.ingles = evaluar_ingles(
                descripcion,
                reglas_ingles.get("nivel_maximo", "B1"),
                reglas_ingles.get("descartar_avisos_en_ingles", True),
            )
            if not ok:
                log.info("Descartada por inglés (%s): %s | %s", j.ingles, j.title, j.company)
                estado.marcar(j.id)
                continue
        elegidas.append(j)
    return elegidas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--test-telegram", action="store_true")
    ap.add_argument("--config", default=str(RAIZ / "config.yaml"))
    args = ap.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cargar_env()

    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    tg = Telegram(token, chat) if token and chat else None
    if not tg and not args.dry_run:
        sys.exit("Faltan TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (ver README).")

    if args.test_telegram:
        ok = tg.enviar("✅ Buscalin conectado. Te voy a avisar de ofertas nuevas acá.")
        sys.exit(0 if ok else 1)

    cfg = yaml.safe_load(Path(args.config).read_text("utf-8"))
    estado = Estado(RAIZ / "data" / "vistos.json")

    jobs = recolectar(cfg, estado)
    nuevas = seleccionar(jobs, cfg, estado)
    log.info("Total: %d | a notificar: %d", len(jobs), len(nuevas))

    if args.dry_run:
        for j in nuevas:
            print(f"- [{j.modalidad or '?'} | inglés: {j.ingles or '?'}] {j.title} | {j.company} | {j.location} | {j.posted}\n  {j.url}")
        return

    if estado.bloqueos_seguidos == AVISAR_TRAS_BLOQUEOS:
        tg.enviar(
            "⚠️ <b>Buscalin:</b> hace unas 3 horas que LinkedIn no responde a las búsquedas "
            "(está limitando los pedidos). Suele resolverse solo. Si sigue así mañana, "
            "probá con menos búsquedas en la configuración."
        )

    for j in nuevas:
        if not tg.enviar_oferta(j):
            estado.vistos.pop(j.id, None)  # reintentar en la próxima corrida
        else:
            estado.marcar(j.id)
    estado.guardar()


if __name__ == "__main__":
    main()
