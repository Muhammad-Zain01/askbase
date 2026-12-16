"""Extract searchable text from Word, Excel, PowerPoint and CSV files.

Each reader yields `(page, text)`. Slides have a number; the other formats have no fixed pages. Hidden sheets,
hidden slides and speaker notes are left out, because indexed text can be published to visitors.
"""
import csv
from datetime import datetime, time
from io import BytesIO, StringIO
from zipfile import BadZipFile, ZipFile

from docx import Document as WordDocument
from docx.table import Table
from openpyxl import load_workbook
from pptx import Presentation

from app.core.errors import ServiceError

# Office files are ZIP archives. Bound what a small upload can expand to before a parser reads it.
MAX_UNPACKED_BYTES = 50 * 1024 * 1024


def cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime) and value.time() == time():
        value = value.date()
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return " ".join(str(value).split())


def labelled_rows(rows):
    """Repeat the column names on every row, so a passage still makes sense when it is cut from the table.

    The first row with several values holds the column names. Single values above it are titles.
    """
    header, described = None, False
    for row in rows:
        cells = [cell_text(value) for value in row]
        filled = [cell for cell in cells if cell]
        if not filled:
            continue
        if header is None:
            if len(filled) == 1:
                yield filled[0]
            else:
                header = cells
            continue
        described = True
        names = header + [""] * (len(cells) - len(header))
        yield " | ".join(f"{name}: {cell}" if name else cell for name, cell in zip(names, cells, strict=False) if cell)
    if header and not described:
        yield " | ".join(cell for cell in header if cell)


def csv_pages(content: bytes):
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ServiceError(422, "Save this document as UTF-8 and try again.") from exc
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel  # One column, or too little text to tell.
    try:
        yield None, "\n".join(labelled_rows(csv.reader(StringIO(text, newline=""), dialect)))
    except csv.Error as exc:
        raise ServiceError(422, "Could not read this CSV file.") from exc


def word_pages(content: bytes):
    blocks = []
    for block in WordDocument(BytesIO(content)).iter_inner_content():
        if isinstance(block, Table):
            blocks.append("\n".join(table_lines(block)))
        else:
            blocks.append(block.text.strip())
    yield None, "\n\n".join(block for block in blocks if block)


def table_lines(table):
    for row in table.rows:
        cells = []
        for cell in row.cells:
            # A merged cell is repeated for every column it covers.
            if not cells or cells[-1][0] is not cell._tc:
                cells.append((cell._tc, cell_text(cell.text)))
        line = " | ".join(text for _, text in cells if text)
        if line:
            yield line


def workbook_pages(content: bytes):
    workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
    try:
        for sheet in workbook.worksheets:
            if sheet.sheet_state != "visible":
                continue
            sheet.reset_dimensions()  # Some programs save a wrong size, which would cut the rows short.
            lines = list(labelled_rows(sheet.iter_rows(values_only=True)))
            if lines:
                yield None, "\n".join([f"Sheet: {sheet.title}", *lines])
    finally:
        workbook.close()


def slide_pages(content: bytes):
    for number, slide in enumerate(Presentation(BytesIO(content)).slides, start=1):
        if slide._element.get("show") not in ("0", "false"):
            yield number, "\n\n".join(shape_text(slide.shapes))


def shape_text(shapes):
    for shape in shapes:
        if hasattr(shape, "shapes"):
            yield from shape_text(shape.shapes)
        elif shape.has_text_frame and shape.text_frame.text.strip():
            yield shape.text_frame.text.strip()
        elif getattr(shape, "has_table", False):
            yield "\n".join(
                line for row in shape.table.rows
                if (line := " | ".join(text for cell in row.cells if (text := cell_text(cell.text))))
            )


OFFICE_READERS = {".docx": word_pages, ".xlsx": workbook_pages, ".pptx": slide_pages}


def office_pages(extension: str, content: bytes):
    try:
        with ZipFile(BytesIO(content)) as archive:
            unpacked = sum(item.file_size for item in archive.infolist())
    except BadZipFile as exc:
        raise ServiceError(422, "Could not read this file. Remove any password and save it again as "
                                f"{extension}.") from exc
    if unpacked > MAX_UNPACKED_BYTES:
        raise ServiceError(413, "This file is too large when unpacked. Split it into smaller files.")
    try:
        return list(OFFICE_READERS[extension](content))
    except Exception as exc:
        # The parsers have no common error type: a damaged part can surface as almost any exception.
        raise ServiceError(422, f"Could not read this {extension} file. Open it, save it again and retry.") from exc
