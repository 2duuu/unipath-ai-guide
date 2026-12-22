"""
Quiz question text in the student's interface language.

The quiz definitions in initial.py and extended.py are the English source.
This module overlays Romanian display text (question, option labels and
option descriptions) without touching question IDs, option IDs, types or
fields, so answers and scoring are identical in every language.

The language is negotiated from the Accept-Language header only; it is
never read from the URL. Decision: docs/decisions/0002-translated-quiz-questions.md
"""
from __future__ import annotations

import copy
from typing import Any, Dict, Iterable, List, Optional

DEFAULT_LANGUAGE = "en"
SUPPORTED_LANGUAGES = ("en", "ro")

# Option labels that are written the same way in Romanian ("question.option").
SAME_IN_BOTH_LANGUAGES = {
    "program_duration.master",
    "bus_environment.startup",
    "bus_geographic.global",
    "bus_geographic.regional",
    "bus_geographic.local",
}


def resolve_language(accept_language: Optional[str]) -> str:
    """Pick "ro" or "en" from an Accept-Language header (RFC 9110 q-values)."""
    if not accept_language:
        return DEFAULT_LANGUAGE
    candidates = []
    for position, part in enumerate(accept_language.split(",")):
        pieces = [p.strip() for p in part.split(";")]
        tag = pieces[0].lower()
        if not tag:
            continue
        quality = 1.0
        for param in pieces[1:]:
            if param.startswith("q="):
                try:
                    quality = float(param[2:])
                except ValueError:
                    quality = 0.0
        primary = tag.split("-")[0]
        if primary in SUPPORTED_LANGUAGES and quality > 0:
            # Higher quality first; earlier position breaks ties.
            candidates.append((-quality, position, primary))
    return min(candidates)[2] if candidates else DEFAULT_LANGUAGE


# --- Course-interest questions --------------------------------------------

COURSE_OPTIONS = ["high", "medium", "low", "none"]

COURSE_TEXT = {
    "en": {
        "intro": "Rate your interest in this course:",
        "part_of": '"{course}" - Part of "{program}" program',
        "descriptions": {
            "high": "High - Very interested, would definitely apply",
            "medium": "Medium - Somewhat interested",
            "low": "Low - Slight interest",
            "none": "None - Not interested",
        },
    },
    "ro": {
        "intro": "Cât de mult te interesează acest curs?",
        "part_of": '"{course}" - parte din programul "{program}"',
        "labels": {"high": "mult", "medium": "moderat", "low": "puțin", "none": "deloc"},
        "descriptions": {
            "high": "Mult - Mă interesează foarte mult, aș aplica sigur",
            "medium": "Moderat - Mă interesează într-o oarecare măsură",
            "low": "Puțin - Mă interesează puțin",
            "none": "Deloc - Nu mă interesează",
        },
    },
}


def _course_question_text(language: str, course: str, program: str, university: str, location: str) -> str:
    text = COURSE_TEXT[language]
    # str.replace, not str.format: catalog names are data and may contain braces.
    part_of = text["part_of"].replace("{course}", course).replace("{program}", program)
    return f"{text['intro']}\n\n{part_of}\n{university} - {location}\n"


def course_interest_question(
    course_id: int,
    course_name: str,
    program_name: str,
    university_name: str,
    university_location: str,
) -> Dict[str, Any]:
    """English course-interest question; localize_questions translates it."""
    return {
        "id": f"course_interest_{course_id}",
        "question": _course_question_text("en", course_name, program_name, university_name, university_location),
        "type": "choice",
        "field": "course_preferences",
        "course_id": course_id,
        "options": list(COURSE_OPTIONS),
        "descriptions": dict(COURSE_TEXT["en"]["descriptions"]),
        # Kept so the text can be rebuilt in another language; not shown.
        "course_context": {
            "course": course_name,
            "program": program_name,
            "university": university_name,
            "location": university_location,
        },
    }


# --- Romanian overlay for the static questions -----------------------------
# question id -> {"question": ..., "labels": {option: ...}, "descriptions": {option: ...}}

RO: Dict[str, Dict[str, Any]] = {
    # Initial quiz
    "program_duration": {
        "question": "Ce tip de program de studii te interesează?",
        "labels": {"bachelor": "licență", "master": "master", "doctoral": "doctorat"},
        "descriptions": {
            "bachelor": "Studii de licență (3-4 ani, primul ciclu universitar)",
            "master": "Studii de master (1-2 ani, după licență)",
            "doctoral": "Studii doctorale / doctorat (3-5+ ani, orientat spre cercetare)",
        },
    },
    "fields_of_interest": {
        "question": "Ce domenii te interesează? (Poți alege mai multe)",
        "labels": {
            "stem": "STEM",
            "business": "afaceri",
            "arts_humanities": "arte și științe umaniste",
            "social_sciences": "științe sociale",
            "health_medical": "sănătate și medicină",
            "engineering": "inginerie",
            "law": "drept",
            "education": "educație",
            "other": "altceva",
        },
        "descriptions": {
            "stem": "STEM (științe, tehnologie, inginerie, matematică)",
            "business": "Afaceri și management",
            "arts_humanities": "Arte și științe umaniste",
            "social_sciences": "Științe sociale",
            "health_medical": "Sănătate și medicină",
            "engineering": "Inginerie",
            "law": "Drept",
            "education": "Educație",
            "other": "Altceva",
        },
    },
    "career_focus": {
        "question": "Ce vrei să faci după absolvire?",
        "labels": {
            "research_academia": "cercetare și mediul academic",
            "industry": "industrie",
            "entrepreneurship": "antreprenoriat",
            "public_sector": "sectorul public",
            "undecided": "încă nu știu",
        },
        "descriptions": {
            "research_academia": "Să urmez un doctorat, să devin cercetător sau profesor universitar",
            "industry": "Să lucrez în companii consacrate",
            "entrepreneurship": "Să îmi deschid propria afacere sau să mă alătur unui startup",
            "public_sector": "Să lucrez în administrația publică sau în organizații non-profit",
            "undecided": "Încă îmi explorez opțiunile",
        },
    },
    "learning_style": {
        "question": "Cum preferi să înveți?",
        "labels": {
            "theoretical": "teoretic",
            "practical": "practic",
            "balanced": "echilibrat",
            "lab_experimental": "laborator și experimente",
        },
        "descriptions": {
            "theoretical": "Prefer să înțeleg conceptele în profunzime, prin cursuri și lectură",
            "practical": "Învăț făcând proiecte și activități practice",
            "balanced": "Îmi place un amestec de teorie și practică",
            "lab_experimental": "Prefer munca de laborator și experimentele",
        },
    },
    "academic_level": {
        "question": "Cum ți-ai descrie rezultatele școlare?",
        "labels": {
            "excellent": "excelente",
            "good": "bune",
            "average": "medii",
            "below_average": "sub medie",
        },
        "descriptions": {
            "excellent": "Rezultate școlare excelente (GPA: 3.7-4.0)",
            "good": "Rezultate școlare bune (GPA: 3.3-3.6)",
            "average": "Rezultate școlare medii (GPA: 2.7-3.2)",
            "below_average": "Rezultate școlare sub medie (GPA: 2.0-2.6)",
        },
    },
    "budget_level": {
        "question": "Care variantă descrie cel mai bine bugetul tău pentru studii?",
        "labels": {"low": "redus", "medium": "mediu", "high": "ridicat", "no_limit": "fără limită"},
        "descriptions": {
            "low": "Buget redus (~2.700 €/an)",
            "medium": "Buget mediu (~5.400 €/an)",
            "high": "Buget ridicat (~11.000+ €/an)",
            "no_limit": "Nicio limită anume de buget",
        },
    },
    "location_preference": {
        "question": "Unde vrei să studiezi?",
        "labels": {
            "romania": "România",
            "europe_abroad": "în Europa, în străinătate",
            "outside_europe": "în afara Europei",
            "no_preference": "nicio preferință",
        },
        "descriptions": {
            "romania": "România",
            "europe_abroad": "Europa (în străinătate) - alte țări europene, în afara României",
            "outside_europe": "În afara Europei (de exemplu SUA, Canada, Asia etc.)",
            "no_preference": "Nicio preferință - sunt deschis să studiez oriunde",
        },
    },
    "language_preference": {
        "question": "În ce limbă preferi să se predea?",
        "labels": {
            "english_only": "doar engleză",
            "romanian_only": "doar română",
            "either": "engleză sau română",
            "multilingual": "mai multe limbi",
        },
        "descriptions": {
            "english_only": "Doar engleză - toate cursurile în limba engleză",
            "romanian_only": "Doar română - toate cursurile în limba română",
            "either": "Engleză sau română - mă descurc în ambele",
            "multilingual": "Mai multe limbi - mă interesează programe în engleză + franceză/germană",
        },
    },
    # Extended quiz: learning preferences
    "teaching_format": {
        "question": "Ce mod de predare ți se potrivește cel mai mult? (Poți alege cel mult 2)",
        "labels": {
            "traditional_lectures": "cursuri clasice",
            "interactive_seminars": "seminare interactive",
            "project_based": "învățare prin proiecte",
            "self_paced": "în ritm propriu",
            "case_studies": "studii de caz",
        },
        "descriptions": {
            "traditional_lectures": "Cursuri clasice, cu luat notițe",
            "interactive_seminars": "Seminare interactive și discuții",
            "project_based": "Învățare prin proiecte, în echipă",
            "self_paced": "Învățare în ritm propriu, online sau hibrid",
            "case_studies": "Studii de caz și rezolvarea unor probleme reale",
        },
    },
    "class_size": {
        "question": "Ce mărime a grupei preferi?",
        "labels": {"small": "mică", "medium": "medie", "large": "mare", "no_preference": "nicio preferință"},
        "descriptions": {
            "small": "Mică (sub 30 de studenți) - mai multă atenție individuală",
            "medium": "Medie (30-100 de studenți) - interacțiune echilibrată",
            "large": "Mare (peste 100 de studenți) - perspective mai variate",
            "no_preference": "Nicio preferință - nu contează pentru mine",
        },
    },
    # Extended quiz: STEM
    "stem_focus": {
        "question": "Care domeniu STEM te interesează cel mai mult?",
        "labels": {
            "computer_science": "informatică",
            "data_science": "știința datelor",
            "mathematics_statistics": "matematică și statistică",
            "physics": "fizică",
            "chemistry_biochemistry": "chimie și biochimie",
            "environmental_science": "științele mediului",
        },
        "descriptions": {
            "computer_science": "Informatică și dezvoltare software",
            "data_science": "Știința și analiza datelor",
            "mathematics_statistics": "Matematică și statistică",
            "physics": "Fizică și științe aplicate",
            "chemistry_biochemistry": "Chimie și biochimie",
            "environmental_science": "Științele mediului",
        },
    },
    "stem_theory_practice": {
        "question": "Preferi știința teoretică sau cea aplicată?",
        "labels": {
            "pure_theory": "teorie pură",
            "mostly_theory": "mai mult teorie",
            "balanced": "echilibrat",
            "applied_science": "știință aplicată",
            "industry_applications": "aplicații în industrie",
        },
        "descriptions": {
            "pure_theory": "Teorie pură - concepte abstracte, demonstrații, cercetare fundamentală",
            "mostly_theory": "Mai mult teorie - cu unele aplicații",
            "balanced": "Echilibrat - teorie cu aplicații practice",
            "applied_science": "Știință aplicată - rezolvarea unor probleme reale",
            "industry_applications": "Aplicații în industrie - utilizare practică imediată",
        },
    },
    "stem_interdisciplinary": {
        "question": "Te interesează programele interdisciplinare? (Alege tot ce se potrivește)",
        "labels": {
            "stem_business": "STEM și afaceri",
            "multiple_stem": "mai multe domenii STEM",
            "stem_humanities": "STEM și științe umaniste",
            "no_interdisciplinary": "nu, un singur domeniu",
        },
        "descriptions": {
            "stem_business": "Da - STEM combinat cu afaceri (de exemplu antreprenoriat în tehnologie)",
            "multiple_stem": "Da - mai multe domenii STEM (de exemplu bioinformatică, fizică computațională)",
            "stem_humanities": "Da - STEM combinat cu științe umaniste sau sociale",
            "no_interdisciplinary": "Nu - prefer să mă concentrez în profunzime pe un singur domeniu",
        },
    },
    # Extended quiz: additional preferences
    "international_plans": {
        "question": "Plănuiești să lucrezi în străinătate după absolvire?",
        "labels": {
            "yes_abroad": "da, în străinătate",
            "maybe": "poate",
            "no_romania": "nu, rămân în România",
            "undecided": "încă nu știu",
        },
        "descriptions": {
            "yes_abroad": "Da - vreau să lucrez în străinătate (UE, SUA etc.)",
            "maybe": "Poate - sunt deschis la această variantă",
            "no_romania": "Nu - plănuiesc să rămân în România",
            "undecided": "Încă nu știu",
        },
    },
    # Extended quiz: business
    "bus_specialization": {
        "question": "Care domeniu din afaceri te interesează cel mai mult?",
        "labels": {
            "finance_banking": "finanțe și bănci",
            "marketing_brand": "marketing",
            "management_leadership": "management și leadership",
            "entrepreneurship": "antreprenoriat",
            "international_business": "afaceri internaționale",
            "hr_organizational": "resurse umane",
        },
        "descriptions": {
            "finance_banking": "Finanțe și bănci",
            "marketing_brand": "Marketing și managementul brandului",
            "management_leadership": "Management și leadership",
            "entrepreneurship": "Antreprenoriat și startupuri",
            "international_business": "Afaceri și comerț internațional",
            "hr_organizational": "Resurse umane și dezvoltare organizațională",
        },
    },
    "bus_environment": {
        "question": "În ce tip de mediu de afaceri preferi să lucrezi?",
        "labels": {
            "corporate": "corporație",
            "startup": "startup",
            "consulting": "consultanță",
            "family_business": "afacere de familie",
            "social_enterprise": "întreprindere socială",
        },
        "descriptions": {
            "corporate": "Corporație - companii mari și consacrate (Fortune 500)",
            "startup": "Startup - companii mici, inovatoare, cu ritm alert",
            "consulting": "Consultanță - activități de consiliere și strategie",
            "family_business": "Afacere de familie - structuri tradiționale de afaceri",
            "social_enterprise": "Întreprindere socială - afaceri cu impact social",
        },
    },
    "bus_work_style": {
        "question": "Preferi munca analitică sau cea creativă?",
        "labels": {
            "highly_analytical": "foarte analitică",
            "more_analytical": "mai mult analitică",
            "balanced": "echilibrată",
            "more_creative": "mai mult creativă",
            "highly_creative": "foarte creativă",
        },
        "descriptions": {
            "highly_analytical": "Foarte analitică - date, cifre, modelare financiară",
            "more_analytical": "Mai mult analitică - cu puțină creativitate",
            "balanced": "Echilibrată - în egală măsură analiză și creativitate",
            "more_creative": "Mai mult creativă - strategie, marketing, inovație",
            "highly_creative": "Foarte creativă - construirea brandului, design thinking",
        },
    },
    "bus_geographic": {
        "question": "Te interesează afacerile internaționale?",
        "labels": {"global": "global", "regional": "regional", "local": "local", "undecided": "încă nu știu"},
        "descriptions": {
            "global": "Da - vreau să lucrez la nivel global sau în companii multinaționale",
            "regional": "Regional - cu accent pe piețele din Europa de Est și UE",
            "local": "Local - în principal piața din România",
            "undecided": "Încă nu știu",
        },
    },
    # Extended quiz: arts and humanities
    "arts_specialization": {
        "question": "Care domeniu din arte și științe umaniste te interesează cel mai mult?",
        "labels": {
            "literature_languages": "literatură și limbi străine",
            "history_philosophy": "istorie și filosofie",
            "visual_arts": "arte vizuale",
            "performing_arts": "arte ale spectacolului",
            "cultural_studies": "studii culturale",
            "communications_media": "comunicare și media",
        },
        "descriptions": {
            "literature_languages": "Literatură și limbi străine",
            "history_philosophy": "Istorie și filosofie",
            "visual_arts": "Arte vizuale și design",
            "performing_arts": "Arte ale spectacolului (muzică, teatru, dans)",
            "cultural_studies": "Studii culturale",
            "communications_media": "Comunicare și media",
        },
    },
    # Extended quiz: social sciences
    "social_specialization": {
        "question": "Care domeniu din științele sociale te interesează cel mai mult?",
        "labels": {
            "psychology": "psihologie",
            "sociology": "sociologie",
            "political_science": "științe politice",
            "economics": "economie",
            "anthropology": "antropologie",
            "international_relations": "relații internaționale",
        },
        "descriptions": {
            "psychology": "Psihologie",
            "sociology": "Sociologie",
            "political_science": "Științe politice",
            "economics": "Economie",
            "anthropology": "Antropologie",
            "international_relations": "Relații internaționale",
        },
    },
    # Extended quiz: health and medicine
    "med_specialization": {
        "question": "Care domeniu din sănătate te interesează?",
        "labels": {
            "medicine": "medicină",
            "dental_medicine": "medicină dentară",
            "pharmacy": "farmacie",
            "nursing_healthcare_mgmt": "asistență medicală și management sanitar",
            "biomedical_research": "cercetare biomedicală",
            "public_health": "sănătate publică",
        },
        "descriptions": {
            "medicine": "Medicină (medicină generală)",
            "dental_medicine": "Medicină dentară",
            "pharmacy": "Farmacie și științe farmaceutice",
            "nursing_healthcare_mgmt": "Asistență medicală și management sanitar",
            "biomedical_research": "Științe biomedicale și cercetare",
            "public_health": "Sănătate publică și epidemiologie",
        },
    },
    "med_patient_interaction": {
        "question": "Cât de mult contact cu pacienții îți dorești în carieră?",
        "labels": {"high": "mult", "moderate": "moderat", "low": "puțin", "variable": "variabil"},
        "descriptions": {
            "high": "Mult - îngrijire directă a pacienților (medic, medic dentist, asistent medical)",
            "moderate": "Moderat - contact ocazional cu pacienții (farmacist, specialist)",
            "low": "Puțin - mai ales cercetare și muncă de laborator",
            "variable": "Variabil - depinde de drumul profesional ales",
        },
    },
    # Extended quiz: engineering
    "eng_specialization": {
        "question": "Care domeniu din inginerie te interesează cel mai mult?",
        "labels": {
            "software_computer": "software și calculatoare",
            "mechanical": "inginerie mecanică",
            "electrical_electronics": "inginerie electrică și electronică",
            "civil_construction": "construcții",
            "chemical_materials": "inginerie chimică și a materialelor",
            "aerospace_transportation": "aerospațială și transporturi",
        },
        "descriptions": {
            "software_computer": "Ingineria software și a calculatoarelor",
            "mechanical": "Inginerie mecanică (auto, robotică, producție)",
            "electrical_electronics": "Inginerie electrică și electronică",
            "civil_construction": "Inginerie civilă și construcții",
            "chemical_materials": "Inginerie chimică și a materialelor",
            "aerospace_transportation": "Inginerie aerospațială și a transporturilor",
        },
    },
    "software_focus": {
        "question": "Din ingineria software și a calculatoarelor, ce te entuziasmează? (Alege cel mult 2)",
        "labels": {
            "ai_ml": "inteligență artificială",
            "cybersecurity": "securitate cibernetică",
            "web_mobile": "web și mobil",
            "embedded_iot": "sisteme încorporate și IoT",
            "data_science": "știința datelor",
            "cloud_devops": "cloud și DevOps",
        },
        "descriptions": {
            "ai_ml": "Inteligență artificială și învățare automată",
            "cybersecurity": "Securitate cibernetică și securitatea rețelelor",
            "web_mobile": "Dezvoltarea de aplicații web și mobile",
            "embedded_iot": "Sisteme încorporate și IoT",
            "data_science": "Știința datelor și big data",
            "cloud_devops": "Cloud computing și DevOps",
        },
    },
    "eng_work_type": {
        "question": "Ce tip de muncă în inginerie ți se potrivește?",
        "labels": {
            "design_innovation": "proiectare și inovație",
            "analysis_optimization": "analiză și optimizare",
            "research_development": "cercetare și dezvoltare",
            "implementation_production": "implementare și producție",
        },
        "descriptions": {
            "design_innovation": "Proiectare și inovație - crearea de soluții noi",
            "analysis_optimization": "Analiză și optimizare - îmbunătățirea sistemelor existente",
            "research_development": "Cercetare și dezvoltare - explorarea tehnologiilor de vârf",
            "implementation_production": "Implementare și producție - construirea de produse reale",
        },
    },
    "eng_industry": {
        "question": "În ce industrie ți-ar plăcea să lucrezi? (Alege cel mult 2)",
        "labels": {
            "technology_software": "tehnologie și software",
            "automotive_transportation": "auto și transporturi",
            "energy_sustainability": "energie și sustenabilitate",
            "manufacturing_industry4": "producție și Industria 4.0",
            "healthcare_medtech": "sănătate și tehnologie medicală",
            "undecided": "încă nu știu",
        },
        "descriptions": {
            "technology_software": "Tehnologie și software",
            "automotive_transportation": "Industria auto și transporturi",
            "energy_sustainability": "Energie și sustenabilitate",
            "manufacturing_industry4": "Producție și Industria 4.0",
            "healthcare_medtech": "Sănătate și tehnologie medicală",
            "undecided": "Încă nu știu / mai multe interese",
        },
    },
    # Extended quiz: other fields (free-text answer)
    "generic_focus": {
        "question": "Ce aspect al domeniului tău te interesează cel mai mult?",
    },
}


def _localize_one(question: Dict[str, Any], language: str) -> Dict[str, Any]:
    result = copy.deepcopy(question)
    options: Iterable[str] = result.get("options") or []
    context = result.pop("course_context", None)

    # English labels: the option IDs in words, as the quiz showed them before.
    result["labels"] = {option: option.replace("_", " ") for option in options}
    result["descriptions"] = dict(result.get("descriptions") or {})

    if language == DEFAULT_LANGUAGE:
        return result

    if context is not None and language in COURSE_TEXT:
        text = COURSE_TEXT[language]
        result["question"] = _course_question_text(
            language, context["course"], context["program"], context["university"], context["location"]
        )
        result["labels"].update(text.get("labels", {}))
        result["descriptions"].update(text["descriptions"])
        return result

    overlay = RO.get(result.get("id", "")) if language == "ro" else None
    if not overlay:
        # Not translated yet: keep the English text rather than failing.
        return result
    result["question"] = overlay.get("question", result["question"])
    result["labels"].update({k: v for k, v in overlay.get("labels", {}).items() if k in result["labels"]})
    result["descriptions"].update(
        {k: v for k, v in overlay.get("descriptions", {}).items() if k in result["descriptions"]}
    )
    return result


def localize_questions(questions: List[Dict[str, Any]], language: str) -> List[Dict[str, Any]]:
    """Copies of the questions with display text in the given language."""
    if language not in SUPPORTED_LANGUAGES:
        language = DEFAULT_LANGUAGE
    return [_localize_one(question, language) for question in questions]
