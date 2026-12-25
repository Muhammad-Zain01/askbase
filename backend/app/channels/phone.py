"""Phone numbers in international format, and when two of them are the same person."""
import re

PHONE = re.compile(r"\+[1-9][0-9]{6,14}")


def clean_phone(value: str) -> str:
    """`+15551234567`: spaces, dashes, dots and brackets are removed, and nothing is guessed."""
    value = re.sub(r"[\s().\-\u00a0\u2010-\u2015]", "", value)
    if not PHONE.fullmatch(value):
        raise ValueError("Enter phone numbers with the country code, such as +15551234567.")
    return value


def same_number(value: str) -> str:
    """The number as it is compared, never as it is shown. WhatsApp may add or drop one digit in Brazil (the 9 after the
    area code) and in Mexico (the 1 after the country code), so both forms are one person there."""
    digits = value.removeprefix("+")
    if len(digits) == 13 and ((digits.startswith("55") and digits[4] == "9") or digits.startswith("521")):
        return digits[:4] + digits[5:] if digits.startswith("55") else "52" + digits[3:]
    return digits
