"""What a student may send for the cost calculator. Contract: "API" in docs/decisions/0036-cost-calculator.md"""
import unicodedata
from typing import Annotated, List, Literal, Optional

from pydantic import (
    AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, StrictInt, StrictStr, create_model, model_validator,
)

MAX_AMOUNT = 1_000_000


def _as_typed(text: str) -> str:
    """Unlike the names of an application, a text keeps its spaces: it is saved while the student types."""
    if any(unicodedata.category(character) in ("Cc", "Cs") for character in text):
        raise ValueError("Control characters are not allowed")
    return text


def _no_text(value):
    if isinstance(value, (bool, str)):
        raise ValueError("Must be a number")
    return value


def _text(longest: int):
    return Annotated[StrictStr, Field(max_length=longest), AfterValidator(_as_typed)]


def _number(**limits):
    return Annotated[int | float, BeforeValidator(_no_text), Field(allow_inf_nan=False, **limits)]


Currency = Literal["EUR", "RON", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK", "HUF", "ISK"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SavedCost(_Strict):
    """What every cost has. `record`: the page takes the amount from the test data, so it is not here."""
    state: Literal["unknown", "not_paid", "amount", "record"]
    amount: Optional[_number(ge=0, le=MAX_AMOUNT)]
    currency: Currency
    frequency: Literal["once", "month", "semester", "year", "trip"]
    months: None
    refundable: None

    @model_validator(mode="after")
    def _amount_if_known(self):
        if (self.amount is not None) != (self.state == "amount"):
            raise ValueError("An amount is there only with the state amount")
        return self


def _cost(*frequencies: str, has_months: bool = False, can_be_refunded: bool = False) -> type[SavedCost]:
    return create_model(
        "Cost", __base__=SavedCost, frequency=(Literal[frequencies], ...),
        **({"months": (Optional[Annotated[StrictInt, Field(ge=1, le=12)]], ...)} if has_months else {}),
        **({"refundable": (Optional[StrictBool], ...)} if can_be_refunded else {}),
    )


Food = _cost("month", has_months=True)
Transport = _cost("month", "semester", "year")


class Rented(_Strict):
    rent: _cost("month", has_months=True)
    utilities: _cost("month")
    deposit: _cost("once", can_be_refunded=True)
    food: Food
    transport: Transport


class AtHome(_Strict):
    food: Food
    transport: Transport


class Homes(_Strict):
    campus: Rented
    off_campus: Rented
    home: AtHome


class SharedCosts(_Strict):
    """The same wherever the student lives."""
    arrival_travel: _cost("once")
    arrival_stay: _cost("once")
    travel_home: _cost("trip")
    tuition: _cost("year", "semester")
    university_deposit: _cost("once", can_be_refunded=True)
    entry_fees: _cost("once")
    service_fees: _cost("semester", "year")
    materials: _cost("year", "semester")
    insurance: _cost("month", "year")
    official_costs: _cost("year", "month", "once")
    personal: _cost("month")


class Extra(_Strict):
    model_config = ConfigDict(extra="forbid", serialize_by_alias=True)

    name: _text(120)
    source: Optional[_text(80)] = Field(alias="from")
    cost: SavedCost


class Scholarship(_Strict):
    amount: Optional[_number(ge=0, le=MAX_AMOUNT)]
    currency: Currency
    frequency: Literal["month", "semester", "year", "once"]


class EstimateContent(_Strict):
    university: _text(200)
    program: _text(200)
    test_university: Optional[_text(40)]
    country: Optional[Literal["DE", "AT", "RO", "NL", "FR", "IT", "DK", "GB", "other"]]
    housing: Literal["campus", "off_campus", "home"]
    study_months: Annotated[StrictInt, Field(ge=1, le=12)]
    semesters: Annotated[StrictInt, Field(ge=1, le=4)]
    trips: Optional[Annotated[StrictInt, Field(ge=0, le=50)]]
    homes: Homes
    costs: SharedCosts
    extras: Annotated[List[Extra], Field(max_length=20)]
    currency: Currency
    years: Annotated[StrictInt, Field(ge=1, le=6)]
    scholarship: Scholarship


class NewEstimate(_Strict):
    content: EstimateContent


class ChangedEstimate(NewEstimate):
    revision: Annotated[StrictStr, Field(min_length=1, max_length=64)]


class NewExport(_Strict):
    format: Literal["pdf", "xlsx"]
    key: Annotated[StrictStr, Field(pattern=r"^[A-Za-z0-9-]{8,64}$")]
