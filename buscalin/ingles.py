"""Detecta el nivel de inglés que pide una oferta a partir de su descripción.

evaluar_ingles(descripcion, nivel_maximo, descartar_aviso_en_ingles)
devuelve (aceptable, etiqueta).

Para cada mención de "inglés"/"English" se toma el calificativo MÁS CERCANO,
así "Inglés intermedio. Excel avanzado" se lee como intermedio.
"""
import re
import unicodedata

NIVELES = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6, "SIN_LIMITE": 99}
CODIGO = {v: k for k, v in NIVELES.items()}

# (nivel, patrón). Ante dos calificativos a la misma distancia gana el más largo,
# así "intermedio-avanzado" (B2) le gana a "intermedio" (B1).
CALIFICATIVOS = [
    (6, r"bilingu\w*|nativ[oa]|native|\bc2\b"),
    (5, r"avanzad[oa]|advanced|fluid[oa]|fluent|fluency|proficien\w*|excelente|excellent"
        r"|strong|full professional|professional working|\bc1\b"),
    (4, r"upper[\s-]*intermediate|intermedio[\s-]*alto|intermedio[\s\-/]*avanzado"
        r"|intermediate[\s\-/]*advanced|\bb2\b"),
    (3, r"intermedi[oa]|intermediate|conversacional|conversational|\bb1\b"),
    (2, r"basic[oa]?|basico|elemental|\ba2\b"),
    (1, r"\ba1\b"),
]

# Inglés pedido como deseable (no excluyente): se acepta siempre.
DESEABLE = r"deseable|valorable|nice to have|is a plus|\bplus\b|preferred|preferably|a favor|bonus"
OBLIGATORIO = r"excluyente|requerido|required|must|indispensable|imprescindible"

ES = {"de", "la", "el", "y", "en", "para", "con", "los", "las", "que", "del", "una", "por"}
EN = {"the", "and", "of", "to", "with", "for", "you", "our", "will", "is", "are", "we", "in"}
NIVEL_AVISO_EN_INGLES = 5  # un aviso escrito en inglés se asume C1


def _norm(s: str) -> str:
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()


def aviso_en_ingles(texto: str) -> bool:
    palabras = re.findall(r"[a-z]+", _norm(texto))
    es = sum(p in ES for p in palabras)
    en = sum(p in EN for p in palabras)
    return en > 20 and en > es * 2


def _calificativo_mas_cercano(t: str, m):
    """(nivel, texto) del calificativo más cercano a la mención m, o (0, '')."""
    ini, fin = max(0, m.start() - 60), min(len(t), m.end() + 60)
    candidatos = []
    for nivel, patron in CALIFICATIVOS:
        for q in re.finditer(patron, t[ini:fin]):
            qs, qe = q.start() + ini, q.end() + ini
            dist = qs - m.end() if qs >= m.end() else m.start() - qe
            candidatos.append((max(dist, 0), -(qe - qs), nivel, q.group(0)))
    if not candidatos:
        return 0, ""
    _, _, nivel, texto = min(candidatos)
    return nivel, texto


def evaluar_ingles(descripcion: str, nivel_maximo: str = "B1",
                   descartar_aviso_en_ingles: bool = True):
    maximo = NIVELES.get(str(nivel_maximo).upper().replace(" ", "_"), NIVELES["B1"])
    t = _norm(descripcion)
    if not t:
        return True, ""
    if aviso_en_ingles(t):
        if descartar_aviso_en_ingles and NIVEL_AVISO_EN_INGLES > maximo:
            return False, "aviso escrito en inglés"
        return True, "aviso escrito en inglés"

    etiqueta = "no lo menciona"
    # "bilingüe" solo, en avisos locales, casi siempre significa español-inglés
    for m in re.finditer(r"\bingles\b|\benglish\b|\bbilingu\w*", t):
        nivel, texto = _calificativo_mas_cercano(t, m)
        alrededor = t[max(0, m.start() - 60): m.end() + 60]
        deseable = re.search(DESEABLE, alrededor) and not re.search(OBLIGATORIO, alrededor)
        if deseable:
            etiqueta = "deseable"
            continue
        if nivel > maximo:
            return False, f"pide inglés {texto} ({CODIGO[nivel]})"
        if nivel and etiqueta != "deseable":
            etiqueta = f"{texto} ({CODIGO[nivel]})"
        elif etiqueta == "no lo menciona":
            etiqueta = "lo menciona sin nivel"
    return True, etiqueta
