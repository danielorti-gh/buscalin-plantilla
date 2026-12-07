# 🔎 Buscalin

**Alertas de ofertas laborales en Telegram, apenas se publican.**

Buscalin revisa LinkedIn cada 30 minutos y te manda por Telegram solo las ofertas
nuevas que encajan con lo que buscás: puesto, zona, modalidad (remoto / híbrido /
presencial) y nivel de inglés que piden. Funciona gratis en GitHub: no hace falta
dejar ninguna computadora prendida.

## 👉 Panel de instalación y configuración

**https://danielorti-gh.github.io/buscalin-plantilla/**

Desde el panel, sin saber programar, podés:
- **Instalarlo** paso a paso (unos 15 minutos).
- **Elegir qué buscar** con un formulario.
- **Ver si está funcionando**, correrlo a mano o pausarlo.

## Resumen de la instalación

1. **Crear tu copia:** botón verde **Use this template → Create a new repository** (elegí *Private*).
2. **Crear un bot de Telegram** con [@BotFather](https://t.me/BotFather) (`/newbot`).
3. **Guardar dos secretos** en tu copia (*Settings → Secrets and variables → Actions*):
   `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`. El panel te ayuda a obtenerlos.
4. **Elegir qué buscar** en el panel y pegar el resultado en `config.yaml`.
5. **Encenderlo:** *Actions → Buscar ofertas → Run workflow*.

## Preguntas rápidas

- **¿Cuesta algo?** No. Usa unos 1.500 de los 2.000 minutos gratis por mes de GitHub.
- **¿Usa mi cuenta de LinkedIn?** No. Lee las ofertas públicas, sin iniciar sesión.
- **¿Quién ve lo que busco?** Si tu copia es privada, solo vos.

---

<details>
<summary><b>Para personas técnicas</b></summary>

### Estructura
| Archivo | Qué hace |
|---|---|
| `main.py` | Orquesta: busca, filtra, notifica y guarda lo ya enviado |
| `buscalin/fuentes.py` | LinkedIn (endpoint público), Greenhouse y Lever |
| `buscalin/ingles.py` | Detecta el nivel de inglés pedido (A1–C2) en la descripción |
| `buscalin/telegram.py` | Envío de mensajes |
| `buscalin/estado.py` | Registro de ofertas ya notificadas (30 días) |
| `config.yaml` | Qué buscar (lo genera el panel) |
| `docs/` | El panel web (GitHub Pages) |
| `.github/workflows/buscar.yml` | Corre cada 30 min en GitHub Actions |

### Correrlo en tu PC
```bash
pip install -r requirements.txt
cp .env.example .env          # completar token y chat id
python main.py --dry-run      # muestra qué encontraría, sin enviar
python main.py --test-telegram
python main.py
```
En Windows, `programar_tarea.ps1` lo registra en el Programador de tareas.

### Detalles
- El endpoint público de LinkedIn ignora el filtro de modalidad, por eso la
  modalidad y el inglés se deducen leyendo el detalle de cada oferta candidata.
- Cada corrida mira la última hora (`ventana_minutos: 60`) y descarta lo ya
  enviado, así los retrasos de GitHub no hacen perder ni repetir ofertas.
- Si LinkedIn bloquea todas las búsquedas ~3 horas seguidas, avisa por Telegram.
</details>
