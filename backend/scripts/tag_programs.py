"""Write our editorial tags into data/catalog.db: each program's quiz field and specializations.

Run from backend/: python -m scripts.tag_programs
We classified the programs from their names alone. Every other value in `program_details` needs an
official source (docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Program data").
"""
from sqlalchemy import create_engine, delete, insert

from app.db.catalog import CATALOG_PATH
from app.db.database import ProgramDetailDB

# Program ID: (field, specializations)
TAGS = {
    1: ("engineering", ["chemical_materials"]),
    2: ("engineering", ["mechanical"]),
    3: ("engineering", ["electrical_electronics"]),
    4: ("computing_it", ["software", "information_systems"]),
    5: ("computing_it", ["ai_data"]),
    6: ("engineering", ["electrical_electronics", "aerospace_transport"]),
    7: ("computing_it", ["cybersecurity"]),
    8: ("health_medicine", ["medicine"]),
    9: ("health_medicine", ["dental_medicine"]),
    10: ("computing_it", ["software"]),
    11: ("business_economics", ["management"]),
    12: ("humanities_languages", ["cultural_studies", "literature_languages"]),
    13: ("computing_it", ["cybersecurity", "ai_data"]),
    14: ("computing_it", ["software"]),
    15: ("business_economics", ["management"]),
    16: ("humanities_languages", ["cultural_studies", "literature_languages"]),
    17: ("business_economics", ["economics", "finance_banking"]),
    18: ("humanities_languages", ["literature_languages"]),
    19: ("natural_sciences_math", ["physics", "chemistry"]),
    20: ("computing_it", ["ai_data"]),
    21: ("architecture_construction", ["civil_engineering"]),
    22: ("computing_it", ["software", "information_systems"]),
    23: ("architecture_construction", ["civil_engineering"]),
    24: ("computing_it", ["software"]),
    25: ("computing_it", ["networks_cloud_iot"]),
    26: ("business_economics", ["tourism_hospitality", "international_business", "management"]),
    27: ("social_sciences", ["international_relations"]),
    28: ("business_economics", ["marketing"]),
    29: ("computing_it", ["information_systems"]),
    30: ("business_economics", ["tourism_hospitality", "management"]),
    31: ("business_economics", ["marketing"]),
    32: ("natural_sciences_math", ["chemistry"]),
    33: ("social_sciences", ["political_science"]),
    34: ("health_medicine", ["dental_medicine"]),
    35: ("health_medicine", ["medicine"]),
    36: ("health_medicine", ["pharmacy"]),
    37: ("computing_it", ["software"]),
}


def main() -> None:
    table = ProgramDetailDB.__table__
    engine = create_engine(f"sqlite:///{CATALOG_PATH}")
    try:
        with engine.begin() as connection:
            table.create(connection, checkfirst=True)
            connection.execute(delete(table).where(table.c.basis == "editorial"))
            connection.execute(insert(table), [
                {"program_id": id, "name": name, "value": value, "basis": "editorial"}
                for id, tags in TAGS.items() for name, value in zip(("quiz_field", "specializations"), tags)
            ])
    finally:
        engine.dispose()
    print(f"Tagged {len(TAGS)} programs in {CATALOG_PATH}")


if __name__ == "__main__":
    main()
