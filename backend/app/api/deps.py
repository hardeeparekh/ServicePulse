from __future__ import annotations

from fastapi import Request

from app.services.events_service import Deps


def deps(request: Request) -> Deps:
    st = request.app.state
    return Deps(llm=st.llm, transcriber=getattr(st, "transcriber", None), http=getattr(st, "http", None))
