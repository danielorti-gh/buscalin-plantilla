"""Fuentes de ofertas laborales. Cada fuente devuelve una lista de Job."""
import logging
import re
import time
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone

import requests
from bs4 import BeautifulSoup

log = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    ),
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
}


@dataclass
class Job:
    id: str
    title: str
    company: str
    location: str
    url: str
    source: str
    posted: str = ""
    modalidad: str = ""  # "Remoto" | "Híbrido" | "Presencial" | "" (desconocida)
    ingles: str = ""  # qué dice el aviso sobre el inglés
    zona_a_confirmar: bool = False  # ubicación vaga (ej. solo la provincia)


# --------------------------------------------------------------------------- #
# LinkedIn (endpoint público de invitados, no requiere login)
# --------------------------------------------------------------------------- #
LINKEDIN_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"


def linkedin(busqueda: dict, ventana_segundos: int, max_paginas: int = 3):
    """Devuelve (ofertas, bloqueado). bloqueado=True si LinkedIn limitó los pedidos."""
    params = {
        "keywords": busqueda["keywords"],
        "location": busqueda.get("ubicacion", ""),
        "f_TPR": f"r{ventana_segundos}",  # publicadas en los últimos N segundos
        "sortBy": "DD",  # más recientes primero
    }
    # Nota: el endpoint de invitados ignora el filtro de modalidad (f_WT),
    # por eso la modalidad se detecta después con linkedin_modalidad().

    jobs, start, bloqueado = [], 0, False
    for _ in range(max_paginas):
        params["start"] = start
        r = None
        for espera in (0, 8, 20):  # reintentos ante rate limit
            time.sleep(espera)
            try:
                r = requests.get(LINKEDIN_URL, params=params, headers=HEADERS, timeout=20)
            except requests.RequestException as e:
                log.warning("LinkedIn error de red: %s", e)
                r = None
                break
            if r.status_code != 429:
                break
        if r is None:
            break
        if r.status_code == 429:
            log.warning("LinkedIn devolvió 429 (rate limit) para %r", busqueda["keywords"])
            bloqueado = start == 0  # bloqueado si ni la primera página respondió
            break
        if r.status_code != 200:
            log.warning("LinkedIn devolvió %s para %r", r.status_code, busqueda["keywords"])
            break
        if not r.text.strip():
            break  # sin (más) resultados

        soup = BeautifulSoup(r.text, "html.parser")
        cards = soup.select("li")
        if not cards:
            break
        for li in cards:
            nodo = li.select_one("[data-entity-urn]")
            m = re.search(r"(\d+)$", nodo["data-entity-urn"]) if nodo else None
            if not m:
                continue
            job_id = m.group(1)
            t = li.select_one("time")
            jobs.append(
                Job(
                    id=f"li:{job_id}",
                    title=_txt(li, ".base-search-card__title"),
                    company=_txt(li, ".base-search-card__subtitle"),
                    location=_txt(li, ".job-search-card__location"),
                    url=f"https://www.linkedin.com/jobs/view/{job_id}/",
                    source="LinkedIn",
                    posted=(t.get_text(strip=True) if t else ""),
                )
            )
        start += len(cards)
        time.sleep(3)  # no martillar el endpoint
    return jobs, bloqueado


def linkedin_detalle(job: Job):
    """Lee el detalle de la oferta. Devuelve (modalidad, descripcion)."""
    job_id = job.id.split(":")[-1]
    url = f"https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}"
    r = None
    for espera in (0, 8, 20):
        time.sleep(espera)
        try:
            r = requests.get(url, headers=HEADERS, timeout=20)
        except requests.RequestException:
            return "", ""
        if r.status_code != 429:
            break
    time.sleep(2)
    if r is None or r.status_code != 200:
        return "", ""
    soup = BeautifulSoup(r.text, "html.parser")
    desc = soup.select_one(".show-more-less-html__markup") or soup.select_one(".description__text")
    descripcion = desc.get_text(" ", strip=True) if desc else ""
    texto = soup.get_text(" ", strip=True)
    return detectar_modalidad(f"{job.title} {texto}"), descripcion


def detectar_modalidad(texto: str) -> str:
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    hibrido = re.search(r"\bhibrid[oa]s?\b|\bhybrid\b", t)
    remoto = re.search(
        r"\bremot[oa]s?\b|\bremote\b|\bhome ?office\b|\bteletrabajo\b|\bwork from home\b", t
    )
    presencial = re.search(r"\bpresencial(es|idad)?\b|\bon-?site\b|\bin-office\b", t)
    if hibrido:
        return "Híbrido"
    if remoto and not presencial:
        return "Remoto"
    if presencial and not remoto:
        return "Presencial"
    return ""


# --------------------------------------------------------------------------- #
# Greenhouse / Lever: portales de empleo de empresas concretas (APIs públicas)
# --------------------------------------------------------------------------- #
def greenhouse(empresa: str) -> list:
    url = f"https://boards-api.greenhouse.io/v1/boards/{empresa}/jobs"
    data = _get_json(url)
    if not data:
        return []
    return [
        Job(
            id=f"gh:{empresa}:{j['id']}",
            title=j.get("title", ""),
            company=empresa,
            location=(j.get("location") or {}).get("name", ""),
            url=j.get("absolute_url", ""),
            source="Greenhouse",
            posted=j.get("first_published") or j.get("updated_at", ""),
        )
        for j in data.get("jobs", [])
    ]


def lever(empresa: str) -> list:
    data = _get_json(f"https://api.lever.co/v0/postings/{empresa}?mode=json")
    if not isinstance(data, list):
        return []
    jobs = []
    for j in data:
        creado = j.get("createdAt")
        posted = (
            datetime.fromtimestamp(creado / 1000, tz=timezone.utc).isoformat() if creado else ""
        )
        jobs.append(
            Job(
                id=f"lv:{empresa}:{j['id']}",
                title=j.get("text", ""),
                company=empresa,
                location=(j.get("categories") or {}).get("location", ""),
                url=j.get("hostedUrl", ""),
                source="Lever",
                posted=posted,
            )
        )
    return jobs


# --------------------------------------------------------------------------- #
def _txt(nodo, selector: str) -> str:
    el = nodo.select_one(selector)
    return el.get_text(" ", strip=True) if el else ""


def _get_json(url: str):
    try:
        r = requests.get(url, headers=HEADERS, timeout=20)
        if r.status_code == 200:
            return r.json()
        log.warning("%s devolvió %s", url, r.status_code)
    except (requests.RequestException, ValueError) as e:
        log.warning("Error consultando %s: %s", url, e)
    return None
