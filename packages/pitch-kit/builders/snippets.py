#!/usr/bin/env python3
"""
snippets.py: piezas de HTML que un builder de caso pide al kit en vez de escribirlas a mano.

    import importlib.util
    spec = importlib.util.spec_from_file_location("snippets", "<kit>/builders/snippets.py")
    snippets = importlib.util.module_from_spec(spec); spec.loader.exec_module(snippets)
    snippets.cta("https://…", kind="review", lang="es")   # <a class="qcta" …>Ver reseña →</a>

cta(): la liga de una cita. La URL nunca se muestra: el texto es un llamado corto en el idioma
del deck ("Ver reseña", "Ver vacante", "Ver publicación"), en una línea (`.qcta` lleva
`white-space:nowrap`) y con la flecha a la altura de la mayúscula. En el PDF la liga sigue viva
(`check-pdf.py` lo revisa). Solo biblioteca estándar.
"""
import html, json, os

LABELS = {
    "es": {"post": "Ver publicación", "review": "Ver reseña", "job": "Ver vacante", "video": "Ver video",
           "article": "Ver nota", "ad": "Ver anuncio"},
    "en": {"post": "See post", "review": "See review", "job": "See job post", "video": "See video",
           "article": "See article", "ad": "See ad"},
    "pt": {"post": "Ver publicação", "review": "Ver avaliação", "job": "Ver vaga", "video": "Ver vídeo",
           "article": "Ver matéria", "ad": "Ver anúncio"},
}
_ICONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "icons.json")


def _arrow():
    try:
        with open(_ICONS, encoding="utf-8") as fh:
            inner = json.load(fh)["ic"].get("arrow-right", "")
    except (OSError, ValueError, KeyError):
        inner = ""
    inner = inner or '<path d="M3 12H21M21 12L14 5M21 12L14 19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>'
    return ('<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
            f'aria-hidden="true">{inner}</svg>')


def cta(href, kind="post", lang="es", label=None):
    """The link of a quote, with no URL shown. kind: post, review, job, video, article, ad."""
    if not href or not str(href).startswith(("http://", "https://")):
        raise ValueError(f"cta: la liga tiene que ser http(s), no {href!r}")
    text = label or LABELS.get(lang, LABELS["es"]).get(kind) or LABELS["es"]["post"]
    return f'<a class="qcta" href="{html.escape(str(href), quote=True)}">{html.escape(text)}{_arrow()}</a>'
