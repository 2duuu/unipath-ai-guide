"""Invented costs of test universities, for trying the cost calculator.

Contract: docs/decisions/0036-cost-calculator.md, "Invented costs".
"""
import json
from collections import Counter
from pathlib import Path
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.core.sample_data import sample_is_on
from app.db.database import BASE_DIR

SAMPLE_SETTING = "COST_SAMPLE_DATA"
SAMPLE_COSTS_PATH = BASE_DIR / "data" / "sample_costs.json"

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Amount = Annotated[float, Field(ge=0, allow_inf_nan=False)]
SPECIAL = "special"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class CostUniversity(_Strict):
    id: Text
    name_en: Text
    name_ro: Text
    city: Text
    country: Text
    study_months: int = Field(ge=1, le=12)
    semesters: int = Field(ge=1, le=4)


class CostRecord(_Strict):
    """Every field must be there, also when it is null."""
    id: Text
    scope: Literal["university", "city", "country"]
    scope_id: Text
    item: Literal[
        "campus_rent", "campus_deposit", "private_rent", "private_deposit", "meal_plan", "food", "transport_ticket",
        "tuition", "university_deposit", "application_fee", "enrolment_fee", "student_union_fee", "service_fee",
        "materials", "health_insurance", "local_tax", "visa_fee", "residence_permit_fee", "travel_home", "personal",
        "arrival_travel", "arrival_stay",
        "special",
    ]
    variant: Optional[Text]
    label_en: Optional[Text]
    label_ro: Optional[Text]
    amount_min: Optional[Amount]
    amount_max: Optional[Amount]
    currency: Optional[Literal["EUR", "RON", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK", "HUF", "ISK"]]
    frequency: Optional[Literal["once", "month", "semester", "year", "trip"]]
    months_billed: Optional[Annotated[int, Field(ge=1, le=12)]]
    applies_to: Optional[Text]
    compulsory: Optional[bool]
    refundable: Optional[bool]
    includes: Optional[List[Literal["utilities", "internet", "transport_ticket"]]]
    basis: Literal["invented"]
    source_url: None
    excerpt: None
    retrieved_at: None
    academic_year: None
    status: Literal["found", "not_published", "not_searched"]

    @model_validator(mode="after")
    def _fits_together(self):
        found = self.status == "found"
        if any((value is not None) != found for value in (self.amount_min, self.amount_max, self.currency, self.frequency)):
            raise ValueError("an amount, its currency and its frequency are there only when it was found")
        if found and self.amount_min > self.amount_max:
            raise ValueError("amount_min is above amount_max")
        special = self.item == SPECIAL
        if special and self.variant is None:
            raise ValueError("a special cost needs a variant")
        if any((label is not None) != special for label in (self.label_en, self.label_ro)):
            raise ValueError("a special cost has labels, and no other one")
        if self.id != "/".join(filter(None, (self.scope_id, self.item, self.variant))):
            raise ValueError("the ID does not say the scope, item and variant")
        return self


class CostData(_Strict):
    universities: List[CostUniversity]
    records: List[CostRecord]

    @model_validator(mode="after")
    def _belongs_together(self):
        scopes = {
            "university": [each.id for each in self.universities],
            "city": [each.city for each in self.universities],
            "country": [each.country for each in self.universities],
        }
        for ids in (scopes["university"], [record.id for record in self.records]):
            if any(count > 1 for count in Counter(ids).values()):
                raise ValueError("an ID is there twice")
        if any(record.scope_id not in scopes[record.scope] for record in self.records):
            raise ValueError("a record belongs to nothing in the file")
        return self


def sample_costs() -> dict:
    """The test universities and their invented costs, or nothing if they are off. RuntimeError if misused."""
    if not sample_is_on(SAMPLE_SETTING):
        return {"universities": [], "records": []}
    try:
        return _read(SAMPLE_COSTS_PATH)
    except (OSError, ValueError) as error:
        raise RuntimeError(f"{SAMPLE_SETTING} is on, but {SAMPLE_COSTS_PATH} could not be read: {error}") from error


def _read(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    CostData.model_validate(data)
    return data
