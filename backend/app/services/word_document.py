"""Read the main Word document only. Never unpack files or resolve linked content."""
from io import BytesIO, StringIO
from xml.parsers import expat
from zipfile import BadZipFile, ZipFile, ZIP_DEFLATED, ZIP_STORED
from zlib import error as CompressionError

from app.core.errors import ServiceError

MAX_XML_BYTES = 8 * 1024 * 1024
NAMESPACES = (
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "http://purl.oclc.org/ooxml/wordprocessingml/main",
)
INVALID = "Could not read this Word file. Save it as an unencrypted .docx file and try again."


def word_text(content: bytes) -> str:
    try:
        with ZipFile(BytesIO(content)) as archive:
            parts = [part for part in archive.infolist() if part.filename == "word/document.xml"]
            if len(parts) != 1 or parts[0].flag_bits & 1 or parts[0].compress_type not in (ZIP_STORED, ZIP_DEFLATED):
                raise ServiceError(422, INVALID)
            if parts[0].file_size > MAX_XML_BYTES:
                raise ServiceError(413, "This Word document expands too far. Split it into smaller files.")
            # Bound the actual decompressor read as well as the declared archive size.
            with archive.open(parts[0]) as part:
                xml = part.read(MAX_XML_BYTES + 1)
            if len(xml) != parts[0].file_size:
                raise ServiceError(422, INVALID)
        return _body(xml)
    except (BadZipFile, CompressionError, EOFError, ValueError, NotImplementedError, expat.ExpatError, LookupError) as exc:
        raise ServiceError(422, INVALID) from exc


def _body(xml: bytes) -> str:
    output = StringIO()
    stack: list[str] = []

    def reject_doctype(*_args):
        raise ServiceError(422, INVALID)

    def start(tag, _attrs):
        namespace, _, name = tag.rpartition("|")
        local = name if namespace in NAMESPACES else ""
        if not stack and local != "document":
            raise ServiceError(422, INVALID)
        if len(stack) >= 128:
            raise ServiceError(422, INVALID)
        stack.append(local)
        if local in ("br", "cr", "tab") and stack[1:2] == ["body"]:
            output.write("\t" if local == "tab" else "\n")

    def end(_tag):
        if stack.pop() == "p" and stack[1:2] == ["body"]:
            output.write("\n")

    def characters(text):
        if stack and stack[-1] == "t" and stack[1:2] == ["body"] and "del" not in stack:
            output.write(text)

    parser = expat.ParserCreate(namespace_separator="|")
    parser.StartDoctypeDeclHandler = reject_doctype
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = characters
    parser.Parse(xml, True)
    return output.getvalue().strip()
