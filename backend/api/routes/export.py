from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Response
from fastapi.responses import StreamingResponse
from typing import Any, Dict, List, Optional
import io
import re


def _download_filename(value: str, extension: str) -> str:
    # A filename is a header value, not a caller-controlled header fragment.
    clean = re.sub(r"[^A-Za-z0-9._-]", "_", value)[:120].strip(".") or "export"
    return clean if clean.lower().endswith(extension) else clean + extension

from sqlalchemy.orm import Session

from backend.api.deps import get_db
from backend.auth.deps import get_current_user
from backend.core.export_engine import export_csv, export_excel
from backend.models import User
from backend.models.core import WatchlistORM
from backend.reports.generator import generate_csv_bytes, generate_pdf_report, generate_xlsx_report, rows_for_data_type

router = APIRouter()

EXPORT_DATASETS = ("watchlist", "positions", "trades", "screening_results", "backtest_trades", "tax_lots")
_EXPORT_MEDIA_TYPES = {
    "csv": ("text/csv", ".csv"),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"),
    "pdf": ("application/pdf", ".pdf"),
}


def _export_rows(db: Session, source: str, user_id: str) -> list[dict[str, Any]]:
    rows = rows_for_data_type(db, source, user_id=user_id)
    if source == "watchlist":
        # The multi-watchlist screen stores symbols on WatchlistORM; the legacy
        # WatchlistItem table only holds older single-list entries.
        for wl in db.query(WatchlistORM).filter(WatchlistORM.user_id == user_id).all():
            for symbol in wl.symbols_json or []:
                rows.append({"id": wl.id, "watchlist_name": wl.name, "ticker": str(symbol)})
    return rows


@router.get("/export/{source}")
def export_get_route(
    source: str,
    format: str = "csv",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download the current user's rows for *source* as CSV, XLSX or PDF."""
    key = source.strip().lower()
    fmt = format.strip().lower()
    if key not in EXPORT_DATASETS:
        raise HTTPException(status_code=404, detail=f"Unknown export dataset: {source}")
    if fmt not in _EXPORT_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported export format: {format}. Use csv, xlsx or pdf.")
    rows = _export_rows(db, key, str(current_user.id))
    title = key.replace("_", " ").title()
    try:
        if fmt == "csv":
            content = generate_csv_bytes(rows)
        elif fmt == "xlsx":
            content = generate_xlsx_report(rows, title=title)
        else:
            content = generate_pdf_report(rows, title=title)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    media_type, extension = _EXPORT_MEDIA_TYPES[fmt]
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{_download_filename(key, extension)}"'},
    )

@router.post("/export/csv")
async def export_csv_route(
    source: str = Body(...),
    data: List[Dict[str, Any]] = Body(...),
    filename: Optional[str] = Body(None)
):
    csv_content = export_csv(data)
    fname = _download_filename(filename or f"export_{source}", ".csv")
    return StreamingResponse(
        io.BytesIO(csv_content.encode()),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'}
    )

@router.post("/export/excel")
async def export_excel_route(
    source: str = Body(...),
    sheets: Dict[str, List[Dict[str, Any]]] = Body(...),
    filename: Optional[str] = Body(None)
):
    excel_bytes = export_excel(sheets)
    fname = _download_filename(filename or f"export_{source}", ".xlsx")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'}
    )
