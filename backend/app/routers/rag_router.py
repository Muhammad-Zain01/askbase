from typing import Annotated

from fastapi import APIRouter, Depends, File, UploadFile

from app.controllers.rag_controller import RagController
from app.dependencies import get_rag_controller
from app.schemas.rag import UploadAccepted

router = APIRouter(prefix="/api", tags=["RAG"])
Controller = Annotated[RagController, Depends(get_rag_controller)]


@router.post("/ingest", status_code=202, response_model=UploadAccepted)
def ingest(file: Annotated[UploadFile, File()], controller: Controller):
    return controller.ingest(file)


@router.get("/documents")
def list_documents(controller: Controller):
    return controller.list_documents()

@router.delete("/documents/{document_id}", status_code=204)
def delete_document(document_id: str, controller: Controller):
    controller.delete_document(document_id)


@router.get("/documents/{document_id}/attempts")
def list_attempts(document_id: str, controller: Controller):
    return controller.list_attempts(document_id)
