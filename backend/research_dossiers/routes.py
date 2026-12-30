from __future__ import annotations

import hashlib
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy.orm import Session
from backend.api.deps import get_db
from backend.auth.deps import get_current_user
from backend.research_dossiers import service
from backend.research_dossiers.computed import fetch_observations, wanted_metrics
from backend.research_dossiers.models import ResearchDossier, DossierRevision
from backend.research_dossiers.schemas import DossierCreate, DossierUpdate, MonitorRequest, EarningsReviewRequest

router = APIRouter(prefix="/api/research/dossiers", tags=["research-dossiers"])


@router.get("")
def list_dossiers(symbol: str | None = None, limit: int = Query(100, ge=1, le=500),
                  db: Session = Depends(get_db), user=Depends(get_current_user)):
    q = db.query(ResearchDossier).filter_by(user_id=user.id)
    if symbol:
        q = q.filter(ResearchDossier.symbol == symbol.strip().upper())
    return {"items": [service.output(r) for r in q.order_by(ResearchDossier.updated_at.desc()).limit(limit).all()]}


@router.post("", status_code=201)
def create_dossier(payload: DossierCreate, db: Session = Depends(get_db), user=Depends(get_current_user)):
    return service.create(db, user.id, payload)


# This route is intentionally public: an unguessable, revocable token grants snapshot-only read access.
@router.get("/shared/{token}")
def shared_dossier(token: str, db: Session = Depends(get_db)):
    row = db.query(ResearchDossier).filter_by(share_hash=hashlib.sha256(token.encode()).hexdigest()).first()
    if not row or not row.shared_snapshot:
        raise HTTPException(404, "Shared research not found")
    return {"dossier": row.shared_snapshot, "read_only": True}


@router.get("/{dossier_id}")
def get_dossier(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    return service.output(service.owned(db, user.id, dossier_id))


@router.patch("/{dossier_id}")
def patch_dossier(dossier_id: str, payload: DossierUpdate, db: Session = Depends(get_db), user=Depends(get_current_user)):
    try:
        return service.update(db, service.owned(db, user.id, dossier_id), payload.model_dump(mode="json", exclude_unset=True))
    except ValidationError as exc:
        raise HTTPException(422, str(exc))


@router.delete("/{dossier_id}")
def delete_dossier(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    row = service.owned(db, user.id, dossier_id)
    db.query(DossierRevision).filter_by(dossier_id=row.id).delete()
    db.delete(row)
    service.commit(db)
    return {"ok": True}


@router.get("/{dossier_id}/revisions")
def list_revisions(dossier_id: str, limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_db), user=Depends(get_current_user)):
    service.owned(db, user.id, dossier_id)
    rows = db.query(DossierRevision).filter_by(dossier_id=dossier_id).order_by(DossierRevision.revision.desc()).limit(limit).all()
    return {"items": [{"revision": r.revision, "snapshot": r.snapshot, "changes": r.changes,
                        "created_at": r.created_at.isoformat()} for r in rows]}


@router.post("/{dossier_id}/monitor")
async def check_dossier(dossier_id: str, payload: MonitorRequest | None = None,
                  db: Session = Depends(get_db), user=Depends(get_current_user)):
    row = service.owned(db, user.id, dossier_id)
    if row.payload.get("source_fetch_enabled") and not (payload and payload.evidence is not None):
        from backend.research_dossiers.source_fetch import fetch_sources
        await fetch_sources(db, row, force=True)
    evidence = [e.model_dump(mode="json") for e in payload.evidence] if payload and payload.evidence is not None else None
    computed = await fetch_observations(row.symbol) if wanted_metrics(row.payload) else None
    return service.monitor(db, row, evidence, computed)


@router.get("/{dossier_id}/export")
def export_dossier(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    return service.export_snapshot(db, service.owned(db, user.id, dossier_id))


@router.get("/{dossier_id}/conditions")
def get_conditions(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    row = service.owned(db, user.id, dossier_id)
    return {"items": service.output(row)["condition_status"], "checked_at": (row.monitor_state or {}).get("last_checked_at")}


@router.post("/{dossier_id}/earnings-reviews")
def save_earnings(dossier_id: str, payload: EarningsReviewRequest, db: Session = Depends(get_db), user=Depends(get_current_user)):
    try:
        return service.save_earnings_review(db, service.owned(db, user.id, dossier_id),
            payload.review.model_dump(mode="json"), payload.expected_revision)
    except ValidationError as exc:
        raise HTTPException(422, str(exc))


@router.get("/{dossier_id}/earnings-context")
async def earnings_context(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    from backend.results_tracker.service import build_history
    from backend.filings_rag.knowledge import build_knowledge
    row = service.owned(db, user.id, dossier_id)
    history = await build_history(row.symbol, quarters=8)
    warnings = []
    try:
        knowledge = await build_knowledge(db, row.symbol, use_llm=False)
        guidance = [{"metric": item.get("metric"), "status": item.get("status"), "period": item.get("period"),
                     "quote": item.get("citation", {}).get("quote") or item.get("statement"),
                     "source_url": item.get("citation", {}).get("source_url"),
                     "citation": item.get("citation")} for item in knowledge.get("guidance", [])]
    except Exception:
        guidance = []
        warnings.append("Management guidance could not be loaded from the filing index. Retry before treating coverage as complete.")
    return {"results": history, "guidance": guidance, "warnings": warnings,
        "note": "Provider figures are reference data. Confirm fiscal period, units and source before saving actuals."}


@router.post("/{dossier_id}/share")
def share_dossier(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    return service.share(db, service.owned(db, user.id, dossier_id))


@router.delete("/{dossier_id}/share")
def revoke_share(dossier_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    row = service.owned(db, user.id, dossier_id)
    row.share_hash = row.shared_snapshot = None
    service.commit(db)
    return {"ok": True}


@router.get("/{dossier_id}/search")
def search_evidence(dossier_id: str, q: str = Query(min_length=1, max_length=2000),
                    as_of: str | None = None, filed_after: str | None = None, period: str | None = None,
                    hybrid: bool = True, db: Session = Depends(get_db), user=Depends(get_current_user)):
    from backend.filings_rag.retrieve import search
    row = service.owned(db, user.id, dossier_id)
    try:
        items = search(db, row.symbol, q, as_of=as_of, filed_after=filed_after,
                       periods=[period] if period else None, hybrid=hybrid)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return {"items": items, "as_of": as_of, "historical_date_policy": "Unknown filing dates excluded when a date filter is used"}


@router.get("/{dossier_id}/passages/{chunk_id}")
def get_passage(dossier_id: str, chunk_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    from backend.filings_rag.store import get_chunks
    row = service.owned(db, user.id, dossier_id)
    item = next((c for c in get_chunks(db, row.symbol) if c["id"] == chunk_id), None)
    if not item:
        raise HTTPException(404, "Passage not found")
    return item
