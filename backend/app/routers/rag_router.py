from typing import Annotated

from fastapi import APIRouter, File, UploadFile

from app.dependencies import ORG_PREFIX, OrgId
from app.http_providers import RagControllerDep
from app.schemas.rag import DocumentResponse, UploadAccepted

router = APIRouter(prefix=ORG_PREFIX, tags=["RAG"])


@router.post("/ingest", status_code=202, response_model=UploadAccepted)
def ingest(org_id: OrgId, file: Annotated[UploadFile, File()], controller: RagControllerDep):
    return controller.ingest(org_id, file)


@router.get("/documents", response_model=list[DocumentResponse], response_model_exclude_unset=True)
def list_documents(org_id: OrgId, controller: RagControllerDep):
    return controller.list_documents(org_id)


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(org_id: OrgId, document_id: str, controller: RagControllerDep):
    controller.delete_document(org_id, document_id)


@router.get("/documents/{document_id}/attempts")
def list_attempts(org_id: OrgId, document_id: str, controller: RagControllerDep):
    return controller.list_attempts(org_id, document_id)
