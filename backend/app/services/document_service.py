from io import BytesIO
from pathlib import Path

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from app.core.config import Settings
from app.core.errors import ServiceError
from app.schemas.rag import StoredPassage


def extract_pages(filename: str, content: bytes):
    extension = Path(filename).suffix.lower()
    if extension in (".txt", ".md", ".markdown"):
        try:
            yield None, content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ServiceError(422, "Save this document as UTF-8 and try again.") from exc
        return

    if extension != ".pdf":
        raise ServiceError(415, "Upload a PDF, Markdown, or plain text file.")

    try:
        reader = PdfReader(BytesIO(content))
        if reader.is_encrypted:
            raise ServiceError(422, "Encrypted PDFs are unsupported.")
        if len(reader.pages) > 100:
            raise ServiceError(413, "Upload a PDF with 100 pages or fewer.")
        for number, page in enumerate(reader.pages, start=1):
            yield number, page.extract_text() or ""
    except (PyPdfError, ValueError, RecursionError) as exc:
        raise ServiceError(422, "Could not read this PDF.") from exc



class DocumentService:
    def __init__(self, settings: Settings, runtime_settings=None):
        self.settings = settings
        self.runtime_settings = runtime_settings

    def process(self, filename: str, content: bytes) -> list[StoredPassage]:
        if len(content) > self.settings.max_file_size:
            raise ServiceError(413, "Upload a file of 2 MiB or less.")
        config = self.runtime_settings.get() if self.runtime_settings else self.settings
        splitter = RecursiveCharacterTextSplitter(chunk_size=config.chunk_size, chunk_overlap=config.chunk_overlap)
        passages = []
        for page, text in extract_pages(filename, content):
            document = Document(page_content=text, metadata={"filename": filename, "page": page})
            for chunk in splitter.split_documents([document]):
                if len(passages) >= self.settings.max_chunks:
                    raise ServiceError(413, "This document produces too many chunks. Split it into smaller files.")
                passages.append(StoredPassage(
                    **chunk.metadata, chunk=len(passages) + 1, text=chunk.page_content,
                    chunk_size=config.chunk_size, chunk_overlap=config.chunk_overlap
                ))
        if not passages:
            detail = "No text was found in this document."
            if Path(filename).suffix.lower() == ".pdf":
                detail += " Scanned PDFs require OCR."
            raise ServiceError(422, detail)
        return passages
