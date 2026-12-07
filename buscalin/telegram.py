import html
import logging
import time

import requests

log = logging.getLogger(__name__)


class Telegram:
    def __init__(self, token: str, chat_id: str):
        self.url = f"https://api.telegram.org/bot{token}/sendMessage"
        self.chat_id = chat_id

    def enviar(self, texto: str) -> bool:
        for intento in range(3):
            r = requests.post(
                self.url,
                data={
                    "chat_id": self.chat_id,
                    "text": texto,
                    "parse_mode": "HTML",
                    "disable_web_page_preview": "true",
                },
                timeout=20,
            )
            if r.status_code == 200:
                return True
            if r.status_code == 429:  # Telegram pide esperar
                espera = r.json().get("parameters", {}).get("retry_after", 5)
                time.sleep(espera + 1)
                continue
            log.error("Telegram error %s: %s", r.status_code, r.text[:300])
            return False
        return False

    def enviar_oferta(self, job) -> bool:
        e = html.escape
        partes = [f"🆕 <b>{e(job.title)}</b>"]
        if job.company:
            partes.append(f"🏢 {e(job.company)}")
        if job.location:
            partes.append(f"📍 {e(job.location)}"
                          + (" (zona a confirmar)" if job.zona_a_confirmar else ""))
        if job.modalidad:
            icono = {"Remoto": "🌐", "Híbrido": "🔀", "Presencial": "📌"}.get(job.modalidad, "")
            partes.append(f"{icono} {job.modalidad}")
        else:
            partes.append("❔ Modalidad a confirmar")
        if job.ingles:
            partes.append(f"🗣️ Inglés: {e(job.ingles)}")
        partes.append(f"🔎 {e(job.source)}" + (f" · {e(job.posted)}" if job.posted else ""))
        partes.append(f'👉 <a href="{e(job.url, quote=True)}">Ver y postularme</a>')
        ok = self.enviar("\n".join(partes))
        time.sleep(1.1)  # límite ~1 msg/seg por chat
        return ok
