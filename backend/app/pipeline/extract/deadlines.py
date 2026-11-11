"""Turn spoken deadlines ("by Friday", "tomorrow", "fin de semaine") into dates, relative to the
meeting date. The LLM never produces dates; anything ambiguous is flagged for confirmation."""

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

WEEKDAYS = {
    "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6,
    "lundi": 0, "mardi": 1, "mercredi": 2, "jeudi": 3, "vendredi": 4, "samedi": 5, "dimanche": 6,
    "الاثنين": 0, "الإثنين": 0, "الثلاثاء": 1, "الأربعاء": 2, "الاربعاء": 2, "الخميس": 3, "الجمعة": 4,
    "السبت": 5, "الأحد": 6, "الاحد": 6,
}
NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "ten": 10,
           "a": 1, "an": 1, "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5}


@dataclass
class Deadline:
    due: date | None
    needs_confirmation: bool
    note: str = ""


def _end_of_week(d: date) -> date:
    # Work week ends Friday; if the meeting is on the weekend, use next Friday.
    days = (4 - d.weekday()) % 7
    return d + timedelta(days=days)


def resolve_deadline(text: str | None, meeting_dt: datetime) -> Deadline | None:
    if not text:
        return None
    base = meeting_dt.date()
    t = text.strip().lower()
    t = re.sub(r"^(by|before|until|no later than|on|due|d'ici|avant|pour|jusqu'à|jusqu'a|d’ici)\s+", "", t)
    t = re.sub(r"[.!?,;]+$", "", t).strip()

    if re.search(r"\b(next|the next|prochaine?)\s+(meeting|call|sync|standup|réunion)\b|réunion prochaine", t):
        return Deadline(None, True, "relative to the next meeting")
    if re.search(r"\b(asap|as soon as possible|dès que possible|au plus vite)\b", t):
        return Deadline(None, True, "ASAP: no fixed date")
    if re.fullmatch(r"(today|end of (the )?day|eod|tonight|aujourd'hui|ce soir|اليوم)", t):
        return Deadline(base, False)
    if re.fullmatch(r"(tomorrow|demain|غدا|غداً)( morning| afternoon| matin| soir)?", t):
        return Deadline(base + timedelta(days=1), False)
    if re.fullmatch(r"(the )?day after tomorrow|après-demain|apres-demain|بعد غد", t):
        return Deadline(base + timedelta(days=2), False)
    if re.fullmatch(r"(the )?end of (the |this )?week|eow|this week|fin de (la )?semaine|cette semaine", t):
        return Deadline(_end_of_week(base), False)
    if re.fullmatch(r"(the )?end of next week|next week|la semaine prochaine|fin de la semaine prochaine", t):
        d = _end_of_week(base) + timedelta(days=7)
        return Deadline(d, t in ("next week", "la semaine prochaine"), "interpreted as end of next week")
    if re.fullmatch(r"(the )?end of (the |this )?month|fin (du )?mois", t):
        nxt = (base.replace(day=28) + timedelta(days=4)).replace(day=1)
        return Deadline(nxt - timedelta(days=1), False)

    m = re.fullmatch(r"(?:in|within|dans|sous)\s+(\d+|\w+)\s+(day|days|week|weeks|jour|jours|semaine|semaines)", t)
    if m:
        n = int(m.group(1)) if m.group(1).isdigit() else NUMBERS.get(m.group(1))
        if n:
            unit = 7 if m.group(2).startswith(("week", "semaine")) else 1
            return Deadline(base + timedelta(days=n * unit), False)

    m = re.fullmatch(r"(this |next |ce |coming |prochain |le )?(\w+)( prochain)?", t)
    if m and m.group(2) in WEEKDAYS:
        wd = WEEKDAYS[m.group(2)]
        delta = (wd - base.weekday()) % 7
        explicit_next = (m.group(1) or "").strip() in ("next", "prochain") or bool(m.group(3))
        if delta == 0:
            # "Friday" said on a Friday: today or a week from now? Ask.
            return Deadline(base + timedelta(days=7), True, "same weekday as the meeting")
        if explicit_next and delta < 7:
            # "next Friday" is ambiguous in English (this coming one vs the one after)
            return Deadline(base + timedelta(days=delta), True, "'next <weekday>' may mean the following week")
        return Deadline(base + timedelta(days=delta), False)

    # Fall back to dateparser for explicit dates and other languages ("15 mars", "March 3rd", "غدا").
    try:
        import dateparser

        parsed = dateparser.parse(
            text,
            settings={
                "RELATIVE_BASE": meeting_dt.replace(tzinfo=None),
                "PREFER_DATES_FROM": "future",
                "RETURN_AS_TIMEZONE_AWARE": False,
            },
        )
    except Exception:
        parsed = None
    if parsed and parsed.date() >= base - timedelta(days=1):
        has_explicit_date = bool(re.search(r"\d", text))
        return Deadline(parsed.date(), not has_explicit_date, "" if has_explicit_date else "parsed loosely")
    return Deadline(None, True, "could not interpret deadline")
