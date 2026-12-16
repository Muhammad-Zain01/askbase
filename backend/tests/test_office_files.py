"""Word, Excel, PowerPoint and CSV uploads, built with the real file libraries."""
from datetime import datetime
from io import BytesIO
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from docx import Document
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches

from app.core.errors import ServiceError
from app.services import office_text
from app.services.document_service import extract_pages
from tests.support import AppTestCase, chat_result


def saved(document):
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def word_file():
    document = Document()
    document.add_heading("Refund policy")
    document.add_paragraph("Returns are accepted within 30 days.")
    table = document.add_table(rows=2, cols=3)
    for cell, text in zip(table.rows[0].cells, ("Region", "Days", "Fee"), strict=True):
        cell.text = text
    table.cell(1, 0).merge(table.cell(1, 1)).text = "Pakistan"
    table.cell(1, 2).text = "Free"
    document.add_paragraph("Contact support.")
    return saved(document)


def workbook_file():
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Prices"
    for row in (["Price list"], [], ["Code", "Price", "From"], ["AB-1204", 49.0, datetime(2026, 1, 5)], ["AB-1205", None, None]):
        sheet.append(row)
    hidden = workbook.create_sheet("Margins")
    hidden.append(["secret margin"])
    hidden.sheet_state = "hidden"
    return saved(workbook)


def slides_file():
    deck = Presentation()
    for title in ("Overview", "Internal", "Pricing"):
        slide = deck.slides.add_slide(deck.slide_layouts[5])
        slide.shapes.title.text = title
    deck.slides[1]._element.set("show", "0")
    table = slide.shapes.add_table(1, 2, 0, 0, Inches(4), Inches(1)).table
    table.cell(0, 0).text, table.cell(0, 1).text = "Basic", "$10"
    group = slide.shapes.add_group_shape()
    group.shapes.add_textbox(0, 0, Inches(1), Inches(1)).text_frame.text = "Grouped note"
    slide.notes_slide.notes_text_frame.text = "private note"
    return saved(deck)


def test_word_keeps_document_order_and_merged_cells_once():
    assert list(extract_pages("a.DOCX", word_file())) == [(None, (
        "Refund policy\n\nReturns are accepted within 30 days.\n\nRegion | Days | Fee\nPakistan | Free\n\nContact support."))]


def test_excel_labels_each_row_and_skips_hidden_sheets():
    assert list(extract_pages("a.xlsx", workbook_file())) == [(None, (
        "Sheet: Prices\nPrice list\nCode: AB-1204 | Price: 49 | From: 2026-01-05\nCode: AB-1205"))]


def test_powerpoint_uses_slide_numbers_and_skips_hidden_slides_and_notes():
    assert list(extract_pages("a.pptx", slides_file())) == [(1, "Overview"), (3, "Pricing\n\nBasic | $10\n\nGrouped note")]


@pytest.mark.parametrize("content", [b"Code,Price\nAB-1,\"1,200\"\n", b"\xef\xbb\xbfCode;Price\r\nAB-1;1,200\r\n"])
def test_csv_delimiters_and_byte_order_mark(content):
    assert list(extract_pages("a.csv", content)) == [(None, "Code: AB-1 | Price: 1,200")]


def test_small_tables_are_not_lost():
    assert list(office_text.labelled_rows([["only", "header"]])) == ["only | header"]
    assert list(office_text.labelled_rows([["a", "b"], ["1", "2", "extra"]])) == ["a: 1 | b: 2 | extra"]


@pytest.mark.parametrize("name", ["a.docx", "a.xlsx", "a.pptx"])
def test_damaged_and_oversized_files_fail_clearly(name):
    empty_archive = BytesIO()
    with ZipFile(empty_archive, "w") as archive:
        archive.writestr("other.txt", "x")
    # An encrypted or legacy Office file is not a ZIP archive.
    for content in (b"\xd0\xcf\x11\xe0 old", b"", empty_archive.getvalue()):
        with pytest.raises(ServiceError) as error:
            list(extract_pages(name, content))
        assert error.value.status_code == 422
    bomb = BytesIO()
    with ZipFile(bomb, "w", ZIP_DEFLATED) as archive:
        archive.writestr("big.xml", b"0" * 2000)
    with patch.object(office_text, "MAX_UNPACKED_BYTES", 1999), pytest.raises(ServiceError) as error:
        list(extract_pages(name, bomb.getvalue()))
    assert error.value.status_code == 413


class OfficeUploadTests(AppTestCase):
    def test_each_type_is_indexed_and_cited(self):
        files = {"policy.docx": word_file(), "prices.xlsx": workbook_file(), "deck.pptx": slides_file(),
                 "list.csv": b"Code,Price\nZX-9,12\n"}
        for name, content in files.items():
            self.assertEqual(self.upload(name, content).status_code, 202)
        documents = {item["filename"]: item["status"] for item in self.client.get(f"{self.base}/documents").json()}
        self.assertEqual(documents, dict.fromkeys(files, "ready"))
        self.assertEqual({p.payload["page"] for p in self.db.scroll(self.draft, limit=50)[0]
                          if p.payload["filename"] == "deck.pptx"}, {1, 3})
        answer = chat_result(self.client.post(f"{self.base}/chat", json={"question": "Price of ZX-9?"}))
        self.assertEqual(answer["citations"][0]["filename"], "list.csv")

    def test_legacy_formats_are_refused_and_a_broken_file_fails_its_job(self):
        self.assertEqual(self.upload("old.doc", b"x").status_code, 415)
        job_id = self.upload("broken.docx", b"not a zip").json()["job_id"]
        job = self.services.ingestion_jobs.repository.get(self.org_id, job_id)
        self.assertEqual((job["status"], job["stage"]), ("failed", "extracting"))
        self.assertIn(".docx", job["error"])
