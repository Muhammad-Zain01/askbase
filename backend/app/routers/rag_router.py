from typing import Annotated

from fastapi import APIRouter, File, UploadFile

from app.controllers.rag_controller import RagController
from app.dependencies import ORG_PREFIX, OrgId, state_dependency
from app.schemas.rag import DocumentResponse, UploadAccepted

router = APIRouter(prefix=ORG_PREFIX, tags=["RAG"])
Controller = Annotated[RagController, state_dependency("rag_controller")]


@router.post("/ingest", status_code=202, response_model=UploadAccepted)
def ingest(org_id: OrgId, file: Annotated[UploadFile, File()], controller: Controller):
    return controller.ingest(org_id, file)


@router.get("/documents", response_model=list[DocumentResponse], response_model_exclude_unset=True)
def list_documents(org_id: OrgId, controller: Controller):
    return controller.list_documents(org_id)


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(org_id: OrgId, document_id: str, controller: Controller):
    controller.delete_document(org_id, document_id)


@router.get("/documents/{document_id}/attempts")
def list_attempts(org_id: OrgId, document_id: str, controller: Controller):
    return controller.list_attempts(org_id, document_id)
