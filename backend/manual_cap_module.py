"""Manual CAP: consulta del Manual del Modelo CAP y del cuaderno integrado de formularios.

Lo puede consultar cualquier persona con cuenta (miembros, líderes, grupo frontal, pastoral).
El contenido sale de `manual_cap/manual_cap.json`, que se genera con
`manual_cap/build_manual_cap.py` a partir de los PDF de `manual_cap/source/`. Es un
documento institucional de uso interno: por eso no se publica en una carpeta pública y
siempre pide la sesión iniciada. La búsqueda se hace en el celular (el manual pesa ~400 KB)."""
import hashlib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse

from server import get_current_user

router = APIRouter(prefix="/api/manual-cap", tags=["manual-cap"])

BASE = Path(__file__).parent / "manual_cap"
DATA = BASE / "manual_cap.json"
PDFS = {
    "manual": (BASE / "source" / "Manual_CAP_actualizado.pdf", "Manual del Modelo CAP.pdf"),
    "cuaderno": (BASE / "source" / "Cuaderno_formularios_CAP_corregido.pdf", "Cuaderno integrado de formularios CAP.pdf"),
}


@lru_cache(maxsize=1)
def manual_payload() -> tuple[bytes, str]:
    content = DATA.read_bytes()
    return content, hashlib.sha256(content).hexdigest()[:16]


@router.get("")
async def manual(request: Request, current_user: dict = Depends(get_current_user)):
    try:
        content, etag = manual_payload()
    except FileNotFoundError:
        raise HTTPException(status_code=503, detail="El manual todavía no está cargado")
    headers = {"ETag": f'"{etag}"', "Cache-Control": "private, max-age=600"}
    if request.headers.get("if-none-match") == f'"{etag}"':
        return Response(status_code=304, headers=headers)
    return Response(content=content, media_type="application/json; charset=utf-8", headers=headers)


@router.get("/pdf/{which}")
async def manual_pdf(which: Literal["manual", "cuaderno"], current_user: dict = Depends(get_current_user)):
    path, filename = PDFS[which]
    if not path.exists():
        raise HTTPException(status_code=404, detail="Archivo no disponible")
    return FileResponse(path, media_type="application/pdf", filename=filename, headers={"Cache-Control": "private, max-age=3600"})
