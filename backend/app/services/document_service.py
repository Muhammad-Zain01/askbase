from io import BytesIO
from pathlib import Path

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from app.core.config import Settings
from app.core.errors import ServiceError
from app.schemas.rag import StoredPassage
from app.services.office_text import OFFICE_READERS, csv_pages, office_pages

TEXT_EXTENSIONS = (".txt", ".md", ".markdown")
SUPPORTED_EXTENSIONS = (".pdf", *OFFICE_READERS, ".csv", *TEXT_EXTENSIONS)
UNSUPPORTED_FILE = "Upload a PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, Markdown or plain text file."


def extract_pages(filename: str, content: bytes):
    extension = Path(filename).suffix.lower()
    if extension in TEXT_EXTENSIONS:
        try:
            yield None, content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ServiceError(422, "Save this document as UTF-8 and try again.") from exc
        return

    if extension == ".csv":
        yield from csv_pages(content)
        return

    if extension in OFFICE_READERS:
        yield from office_pages(extension, content)
        return

    if extension != ".pdf":
        raise ServiceError(415, UNSUPPORTED_FILE)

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
    def __init__(self, settings: Settings):
        self.settings = settings

    def process(self, filename: str, content: bytes, chunk_size: int, chunk_overlap: int) -> list[StoredPassage]:
        if len(content) > self.settings.max_file_size:
            raise ServiceError(413, "Upload a file of 2 MiB or less.")
        splitter = RecursiveCharacterTextSplitter(chunk_size=chunk_size, chunk_overlap=chunk_overlap)
        passages = []
        for page, text in extract_pages(filename, content):
            document = Document(page_content=text, metadata={"filename": filename, "page": page})
            for chunk in splitter.split_documents([document]):
                if len(passages) >= self.settings.max_chunks:
                    raise ServiceError(413, "This document produces too many chunks. Split it into smaller files.")
                passages.append(StoredPassage(
                    **chunk.metadata, chunk=len(passages) + 1, text=chunk.page_content,
                    chunk_size=chunk_size, chunk_overlap=chunk_overlap
                ))
        if not passages:
            detail = "No text was found in this document."
            if Path(filename).suffix.lower() == ".pdf":
                detail += " Scanned PDFs require OCR."
            raise ServiceError(422, detail)
        return passages
