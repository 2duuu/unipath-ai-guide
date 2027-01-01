"""University catalog endpoints."""
from typing import Optional

from fastapi import APIRouter

from app.catalog.descriptions import description_translations
from app.db.database import SessionLocal
from app.matching.comparison import describe_university

router = APIRouter()


@router.get("/api/universities")
async def get_universities(
    city: Optional[str] = None,
    field: Optional[str] = None,
    search: Optional[str] = None
):
    """Get list of universities with optional filtering."""
    from app.db.database import ProgramDB, UniversityDB
    from app.quiz.v2.data import load_deadlines
    db = SessionLocal()
    try:
        query = db.query(UniversityDB)
        
        # Filter by city if provided
        if city:
            query = query.filter(UniversityDB.city == city)
        
        # Filter by search term in university name
        if search:
            query = query.filter(UniversityDB.name.icontains(search, autoescape=True))
        
        universities = query.order_by(UniversityDB.id).all()
        
        # If field filter is provided, filter by programs
        if field:
            filtered_unis = []
            for uni in universities:
                programs = db.query(ProgramDB).filter(
                    ProgramDB.university_id == uni.id,
                    ProgramDB.field == field
                ).count()
                if programs > 0:
                    filtered_unis.append(uni)
            universities = filtered_unis
        
        deadlines = load_deadlines(db)
        result = []
        for uni in universities:
            # Count programs
            programs_count = db.query(ProgramDB).filter(
                ProgramDB.university_id == uni.id
            ).count()
            
            # Get program fields
            programs = db.query(ProgramDB).filter(
                ProgramDB.university_id == uni.id
            ).order_by(ProgramDB.id).all()
            program_fields = list(set([p.field for p in programs if p.field]))
            
            description = uni.description_en or uni.description or ""
            result.append({
                "id": uni.id,
                "name": uni.name,
                "name_en": uni.name_en or uni.name,
                "city": uni.city,
                "country": uni.country,
                "description": description,
                "description_translations": description_translations(uni.id, description),
                "tuition_annual_eur": uni.tuition_annual_eur,
                "tuition_annual_ron": getattr(uni, "tuition_annual_ron", None),
                "acceptance_rate": uni.acceptance_rate,
                "student_count": uni.student_count,
                "type": uni.type,
                "programs_count": programs_count,
                "program_fields": program_fields,
                "programs": [
                    {"id": p.id, "name": p.name, "application_deadlines": deadlines.get(p.id)}
                    for p in sorted(programs, key=lambda p: (p.name, p.id))
                ],
                "website": uni.website,
                "national_rank": uni.national_rank,
                "comparison": describe_university(uni),
            })
        
        return {"universities": result, "total": len(result)}
    finally:
        db.close()
