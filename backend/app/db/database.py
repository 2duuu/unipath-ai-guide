"""
Database configuration and models for UniHub with SQLite/SQLAlchemy.
"""
import sqlalchemy
from sqlalchemy import create_engine, inspect, text, BigInteger, Column, DateTime, Float, Boolean, JSON, ForeignKey, TypeDecorator, UniqueConstraint
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker, relationship
from typing import List, Optional
from pathlib import Path

from app.core.hosting import working_database_url

# The working database. It holds student data, so it is never tracked by Git.
# The university catalog is copied into it from data/catalog.db (see app/db/catalog.py).
BASE_DIR = Path(__file__).resolve().parents[2]  # backend directory
DB_PATH = BASE_DIR / "data" / "app.db"
# A hosted database closes unused connections, so each one is checked before use (docs/decisions/0038).
engine = create_engine(working_database_url(f"sqlite:///{DB_PATH}"), echo=False, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


# The column types make PostgreSQL accept the same values as SQLite (docs/decisions/0038).
Integer = sqlalchemy.Integer().with_variant(BigInteger(), "postgresql")


class String(TypeDecorator):
    """PostgreSQL cannot store the NUL character, so it becomes the sign for an unreadable one."""
    impl = sqlalchemy.String
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return value.replace("\0", "\ufffd") if isinstance(value, str) else value


class Text(String):
    impl = sqlalchemy.Text
    cache_ok = True


class UniversityDB(Base):
    """University database model."""
    __tablename__ = "universities"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    name_en = Column(String)  # English name
    name_ro = Column(String)  # Romanian name
    
    # Location
    country = Column(String, default="Romania", index=True)
    city = Column(String, index=True)
    address = Column(String)
    location_type = Column(String)  # urban, suburban, rural
    
    # Admission statistics
    acceptance_rate = Column(Float)
    avg_gpa = Column(Float)
    
    # Financial (all in EUR)
    tuition_annual_eur = Column(Integer)  # Annual tuition in Euros
    tuition_eu = Column(Integer)  # For EU students
    tuition_non_eu = Column(Integer)  # For non-EU students
    
    # General info
    size = Column(String)  # small, medium, large
    student_count = Column(Integer)
    description = Column(Text)
    description_en = Column(Text)
    website = Column(String)
    type = Column(String)  # public, private
    founded_year = Column(Integer)
    
    # Rankings
    national_rank = Column(Integer)
    international_rank = Column(Integer)
    
    # Language requirements
    languages_offered = Column(JSON)  # ["Romanian", "English", "French"]
    english_programs = Column(Boolean, default=False)
    
    # Additional data
    application_requirements = Column(JSON)
    deadlines = Column(JSON)
    notable_features = Column(JSON)  # List of notable features
    
    # Relationships
    programs = relationship("ProgramDB", back_populates="university", cascade="all, delete-orphan")
    admission_criteria = relationship("AdmissionCriteriaDB", back_populates="university", cascade="all, delete-orphan")


class ProgramDB(Base):
    """Academic programs/faculties offered by universities."""
    __tablename__ = "programs"
    
    id = Column(Integer, primary_key=True, index=True)
    university_id = Column(Integer, ForeignKey("universities.id"), nullable=False)
    
    name = Column(String, nullable=False)
    name_en = Column(String)
    field = Column(String, index=True)  # stem, business, arts_humanities, etc.
    
    # Program details
    degree_level = Column(String)  # bachelor, master, phd
    duration_years = Column(Integer)
    language = Column(String)  # Romanian, English, etc.
    
    # Program strength
    strength_rating = Column(Float)  # 1-10 scale
    accreditation = Column(JSON)  # List of accreditations
    
    # Program-specific admission criteria (GPA on 0-4 scale)
    avg_gpa = Column(Float, nullable=True)  # Average GPA for admitted students
    acceptance_rate = Column(Float, nullable=True)  # Program acceptance rate (0.0-1.0, e.g., 0.15 = 15%)
    
    # Program-specific tuition (in EUR)
    tuition_annual_eur = Column(Integer, nullable=True)  # Euros

     # Teaching and international opportunities (for extended profile matching)
    teaching_format = Column(JSON, nullable=True)  # Array of teaching formats: ["traditional_lectures", "project_based"]
    international_opportunities = Column(String, nullable=True)  # "high", "medium", or "low"
    theory_practice_balance = Column(String, nullable=True)  # "pure_theory", "mostly_theory", "balanced", "applied_science", "industry_applications"
    
    # Requirements
    specific_requirements = Column(JSON)
    required_subjects = Column(JSON)  # For Baccalaureate
    
    description = Column(Text)
    
    # Relationships
    university = relationship("UniversityDB", back_populates="programs")
    courses = relationship("CourseDB", back_populates="program", cascade="all, delete-orphan")


class CourseDB(Base):
    """Courses within programs."""
    __tablename__ = "courses"
    
    id = Column(Integer, primary_key=True, index=True)
    program_id = Column(Integer, ForeignKey("programs.id"), nullable=False)
    
    name = Column(String, nullable=False)  # Course name
    year_of_study = Column(Integer, nullable=True)  # Optional: 1, 2, 3, 4, etc.
    
    # Relationships
    program = relationship("ProgramDB", back_populates="courses")


class ProgramDetailDB(Base):
    """One known value of a program for quiz version 2. No row means unknown.
    Names, values and where they come from: docs/decisions/0017-quiz-v2-questions-and-scoring.md"""
    __tablename__ = "program_details"
    
    program_id = Column(Integer, ForeignKey("programs.id"), primary_key=True)
    name = Column(String, primary_key=True)
    value = Column(JSON, nullable=False)
    basis = Column(String, nullable=False)  # official, editorial
    
    # Where an official value comes from
    source_url = Column(String)
    excerpt = Column(Text)
    retrieved_at = Column(String)
    academic_year = Column(String)


class AdmissionCriteriaDB(Base):
    """Admission criteria for universities."""
    __tablename__ = "admission_criteria"
    
    id = Column(Integer, primary_key=True, index=True)
    university_id = Column(Integer, ForeignKey("universities.id"), nullable=False)
    
    # Test requirements
    requires_sat = Column(Boolean, default=False)
    requires_act = Column(Boolean, default=False)
    requires_admission_exam = Column(Boolean, default=False)
    admission_exam_details = Column(Text)
    
    # Language requirements
    requires_english_cert = Column(Boolean, default=False)
    min_toefl_score = Column(Integer)
    min_ielts_score = Column(Float)
    
    # Documents
    required_documents = Column(JSON)
    
    # Deadlines
    application_deadline = Column(String)
    early_deadline = Column(String)
    
    # Relationships
    university = relationship("UniversityDB", back_populates="admission_criteria")


def _create_missing_tables():
    """Workers starting together may create the same table, so look again after a failure."""
    attempts = len(Base.metadata.tables)
    for attempt in range(1, attempts + 1):
        try:
            Base.metadata.create_all(bind=engine)
            return
        except DBAPIError:
            if attempt == attempts:
                raise


def _add_missing_columns():
    """Older databases lack these columns (docs/decisions/0016, 0017, 0021 and 0022)."""
    for table, column, kind in (
        (QuizResultDB.__tablename__, "quiz_version", "INTEGER"),
        (SavedQuizAttemptDB.__tablename__, "quiz_version", "INTEGER"),
        (StudentProfileDB.__tablename__, "quiz_answers", "JSON"),
        (StudentProfileDB.__tablename__, "reminder_days", "INTEGER"),
        (ApplicationDateDB.__tablename__, "created_at", "VARCHAR"),
    ):
        if _has_column(table, column):
            continue
        try:
            with engine.begin() as connection:
                connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {kind}"))
        except DBAPIError:
            # Another worker that started at the same time may have added it.
            if not _has_column(table, column):
                raise


def _has_column(table: str, column: str) -> bool:
    return any(existing["name"] == column for existing in inspect(engine).get_columns(table))


def init_db():
    """Create missing tables and columns and bring the university catalog up to date."""
    from app.db.catalog import sync_catalog
    
    _create_missing_tables()
    _add_missing_columns()
    sync_catalog(engine)
    print("Database initialized successfully!")


class StudentProfileDB(Base):
    """Student profile storage."""
    __tablename__ = "student_profiles"
    
    id = Column(Integer, primary_key=True, index=True)
    
    # Authentication fields
    username = Column(String, unique=True, index=True, nullable=True)  # Nullable for backward compatibility
    password_hash = Column(String, nullable=True)  # Hashed password
    is_verified = Column(Boolean, default=False)  # Email verification status
    reset_token = Column(String, nullable=True)  # Password reset token
    reset_token_expiry = Column(String, nullable=True)  # Token expiration
    last_login = Column(String, nullable=True)  # Last login timestamp
    
    # Package & Subscription
    package_tier = Column(String, default="free")  # free, application_prep, guided_support; read it with tier_of
    package_purchased_at = Column(String, nullable=True)  # When package was purchased
    package_expires_at = Column(String, nullable=True)  # Package expiration date (if applicable)
    
    # Personal info
    name = Column(String)
    age = Column(Integer)
    email = Column(String, index=True)
    
    # Academic performance
    gpa = Column(Float)  # 0-4.0 scale
    academic_level = Column(String)  # excellent, good, average
    
    # Preferences
    fields_of_interest = Column(JSON)  # List of fields
    career_goals = Column(Text)
    location_preference = Column(String)
    preferred_cities = Column(JSON)  # List of preferred cities
    budget_max_eur = Column(Integer)
    program_duration = Column(String)  # bachelor, master, doctoral
    language_preference = Column(String)  # english_only, romanian_only, either, multilingual
    
    # Additional info
    extracurriculars = Column(JSON)
    languages = Column(JSON)  # Languages spoken
    needs_english_program = Column(Boolean, default=False)
    
    # Answers of a quiz of version 2, by question ID; version 1 uses the columns above
    quiz_answers = Column(JSON)
    reminder_days = Column(Integer)  # how early to remind of a date; empty until the student chooses
    
    # Matching results (stored for feedback)
    matched_universities = Column(JSON)  # List of matched university IDs
    
    # Extended profile data (from in-depth quiz)
    extended_profile_completed = Column(Boolean, default=False)
    primary_specialization = Column(String)
    learning_style = Column(String)
    career_focus = Column(String)
    program_structure_preference = Column(String)
    course_preferences = Column(JSON)  # Dict of program_id: interest_level
    matched_programs = Column(JSON)  # List of program IDs (if extended quiz completed)
    
    # Metadata
    created_at = Column(String)
    updated_at = Column(String)


class FeedbackDB(Base):
    """User feedback on recommendations."""
    __tablename__ = "feedback"
    
    id = Column(Integer, primary_key=True, index=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"))
    
    # Feedback details
    university_name = Column(String)
    rating = Column(Integer)  # 1-5 stars
    helpful = Column(Boolean)  # Was recommendation helpful?
    comments = Column(Text)
    
    created_at = Column(String)


class QuizResultDB(Base):
    """Store quiz results for each user."""
    __tablename__ = "quiz_results"
    
    id = Column(Integer, primary_key=True, index=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    
    # Quiz type
    quiz_type = Column(String, nullable=False)  # initial, extended
    quiz_version = Column(Integer)  # empty in results from before the quiz versions: version 1
    
    # Main match result
    main_match_field = Column(String)  # The primary field recommendation
    compatibility_score = Column(Float)  # 0-100
    description = Column(Text)  # Description of why this is a good match
    
    # Matched universities (simplified)
    matched_universities = Column(JSON)  # List of university names or IDs
    matched_programs = Column(JSON)  # List of program matches
    
    # Quiz answers (store for reference)
    quiz_answers = Column(JSON)  # Store the answers given
    
    # Metadata
    created_at = Column(String)
    updated_at = Column(String)


class InvoiceDB(Base):
    """Store package purchase invoices."""
    __tablename__ = "invoices"
    
    id = Column(Integer, primary_key=True, index=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    
    # Invoice details
    invoice_number = Column(String, unique=True, nullable=False, index=True)
    package_tier = Column(String, nullable=False)  # also of packages that are not sold any more
    package_name = Column(String, nullable=False)  # Display name
    amount = Column(Float, nullable=False)  # Price in EUR
    currency = Column(String, default="EUR")
    status = Column(String, default="paid")  # paid, pending, cancelled
    
    # Timestamps
    created_at = Column(String, nullable=False)
    
    # Relationship
    student = relationship("StudentProfileDB", backref="invoices")


class SavedQuizAttemptDB(Base):
    """Store saved quiz attempts in user profile history."""
    __tablename__ = "saved_quiz_attempts"
    
    id = Column(Integer, primary_key=True, index=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    
    # Quiz details
    quiz_label = Column(String, nullable=False)  # "Quick quiz" or "Full quiz"
    quiz_type = Column(String, nullable=False)  # "initial" or "extended"
    quiz_version = Column(Integer)  # empty in attempts from before the quiz versions: version 1
    num_questions = Column(Integer)  # Number of questions answered
    
    # Results summary
    main_match = Column(String)  # Best matching university/field
    score_percentage = Column(Float)  # Overall score 0-100
    
    # Full results
    matched_universities = Column(JSON)  # List of matched universities
    quiz_answers = Column(JSON)  # Store answers for reference
    
    # Metadata
    created_at = Column(String)
    updated_at = Column(String)


class LatestResultsDB(Base):
    """The comparison from an account's latest full quiz, as the student saw it. Never holds answers."""
    __tablename__ = "latest_results"
    
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), primary_key=True, autoincrement=False)
    results = Column(JSON, nullable=False)  # the content of a results snapshot
    saved_at = Column(String, nullable=False)  # ISO 8601, UTC


class ApplicationDB(Base):
    """A program that a student applies to. Contract: docs/decisions/0021-applications-and-deadlines.md"""
    __tablename__ = "student_applications"
    # An ID is never used again, because an old tab may still show the entry that had it.
    __table_args__ = (UniqueConstraint("student_profile_id", "program_id"), {"sqlite_autoincrement": True})
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    program_id = Column(Integer)  # empty if typed in; no foreign key, because the catalog can drop a program
    program_name = Column(String, nullable=False)
    university_name = Column(String, nullable=False)
    created_at = Column(String, nullable=False)  # ISO 8601, UTC


class ApplicationDateDB(Base):
    """A date that a student added, of an application or personal."""
    __tablename__ = "student_application_dates"
    __table_args__ = {"sqlite_autoincrement": True}  # as above
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("student_applications.id"), index=True)
    title = Column(String, nullable=False)
    date = Column(String, nullable=False)  # YYYY-MM-DD
    time = Column(String)  # HH:MM, together with its time zone
    time_zone = Column(String)
    note = Column(Text)
    done = Column(Boolean, nullable=False, default=False)
    created_at = Column(String)  # ISO 8601, UTC; empty in rows from before this column


class ApplicationDocumentDB(Base):
    """A document on the checklist of an application, never its content. Contract: docs/decisions/0024-document-checklist.md"""
    __tablename__ = "student_application_documents"
    # A general document is there once; typed ones have no kind and may repeat.
    __table_args__ = (UniqueConstraint("application_id", "kind"), {"sqlite_autoincrement": True})  # as above
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("student_applications.id"), nullable=False, index=True)
    kind = Column(String)  # of a general document, whose name depends on the page's language
    name = Column(String)  # typed by the student; exactly one of the two is set
    status = Column(String, nullable=False)  # todo, in_progress, ready, sent
    due_date = Column(String)  # YYYY-MM-DD
    note = Column(Text)
    created_at = Column(String, nullable=False)  # ISO 8601, UTC


class CVPartDB(Base):
    """One part of a student's CV as they typed it. Contract: docs/decisions/0028-cv-and-letter-training.md"""
    __tablename__ = "student_cv_parts"
    __table_args__ = (UniqueConstraint("student_profile_id", "part"),)
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    part = Column(String, nullable=False)  # contact, education, projects, activities, languages, skills
    content = Column(JSON, nullable=False)
    revision = Column(String, nullable=False)  # a new one at each save
    saved_at = Column(String, nullable=False)  # ISO 8601, UTC


class LetterPartDB(Base):
    """One part of the motivation letter for an application. Contract: docs/decisions/0033-motivation-letter.md"""
    __tablename__ = "student_letter_parts"
    __table_args__ = (UniqueConstraint("application_id", "part"),)
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("student_applications.id"), nullable=False, index=True)
    part = Column(String, nullable=False)  # opening, field, experiences, program, next, details
    content = Column(JSON, nullable=False)
    revision = Column(String, nullable=False)  # a new one at each save
    saved_at = Column(String, nullable=False)  # ISO 8601, UTC


class LetterHistoryDB(Base):
    """How a letter was written: the student's versions and the drafts of the AI."""
    __tablename__ = "student_letter_history"
    __table_args__ = {"sqlite_autoincrement": True}  # the order of the rows
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("student_applications.id"), nullable=False, index=True)
    section = Column(String, nullable=False)
    kind = Column(String, nullable=False)  # version, ai_draft, copied
    text = Column(Text, nullable=False)
    answers = Column(JSON, nullable=False)
    draft = Column(Text)  # the AI draft that the student last put into the text
    copied_from = Column(String)  # the names of the other letter's application
    started_at = Column(String, nullable=False)  # ISO 8601, UTC
    updated_at = Column(String, nullable=False)


class RecommendationPartDB(Base):
    """One part of the help with a recommendation letter. Contract: docs/decisions/0034-recommendation-letter.md"""
    __tablename__ = "student_recommendation_parts"
    __table_args__ = (UniqueConstraint("application_id", "part"),)
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("student_applications.id"), nullable=False, index=True)
    part = Column(String, nullable=False)  # teacher, facts, request, draft
    content = Column(JSON, nullable=False)
    revision = Column(String, nullable=False)  # a new one at each save
    saved_at = Column(String, nullable=False)  # ISO 8601, UTC


class CostEstimateDB(Base):
    """A saved estimate of the cost calculator. Contract: docs/decisions/0036-cost-calculator.md"""
    __tablename__ = "student_cost_estimates"
    __table_args__ = {"sqlite_autoincrement": True}  # the ID of a deleted one is never used again
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    content = Column(JSON, nullable=False)
    revision = Column(String, nullable=False)  # a new one at each save
    saved_at = Column(String, nullable=False)  # ISO 8601, UTC


class CostExportDB(Base):
    """A file that was exported from the cost calculator, for the limit of the package. Nothing of the estimate."""
    __tablename__ = "student_cost_exports"
    __table_args__ = (UniqueConstraint("student_profile_id", "key"),)
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    format = Column(String, nullable=False)  # pdf, xlsx
    key = Column(String, nullable=False)  # from the page, so that a repeated request counts once
    created_at = Column(String, nullable=False)  # ISO 8601, UTC


class ComparisonDB(Base):
    """A pair of programs that a free student compared, for the limit. Contract: docs/decisions/0040-two-packages.md"""
    __tablename__ = "student_comparisons"
    __table_args__ = (UniqueConstraint("student_profile_id", "first_program_id", "second_program_id"),)
    
    id = Column(Integer, primary_key=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    first_program_id = Column(BigInteger, nullable=False)  # the lower of the two
    second_program_id = Column(BigInteger, nullable=False)
    created_at = Column(String, nullable=False)  # ISO 8601, UTC


class ExchangeRatesDB(Base):
    """The last rates that the source gave, in one row. Nothing about a student."""
    __tablename__ = "exchange_rates"
    
    id = Column(Integer, primary_key=True)
    rates = Column(JSON, nullable=False)  # {currency: {"per_euro", "date"}}
    fetched_at = Column(DateTime, nullable=False)  # UTC


class LLMUsageDB(Base):
    """Token usage per LLM call, for monthly budgets. Never stores prompts or answers."""
    __tablename__ = "llm_usage"
    
    id = Column(Integer, primary_key=True, index=True)
    student_profile_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False, index=True)
    month = Column(String, nullable=False, index=True)  # "YYYY-MM" (UTC)
    task = Column(String, nullable=False)  # e.g. "explain_results"
    input_tokens = Column(Integer, nullable=False)
    output_tokens = Column(Integer, nullable=False)
    created_at = Column(String, nullable=False)


class LLMPauseDB(Base):
    """Until when an AI service is not asked. Contract: docs/decisions/0035-switching-between-ai-services.md"""
    __tablename__ = "llm_pauses"
    
    service = Column(String, primary_key=True)  # "<service_name>/<model>"
    until = Column(Float, nullable=False)  # Unix time


class CatalogStateDB(Base):
    """One row: which version of data/catalog.db this database holds."""
    __tablename__ = "catalog_state"
    
    id = Column(Integer, primary_key=True, autoincrement=False)
    sha256 = Column(String, nullable=False)


class LoginFailureDB(Base):
    """A recent failed sign-in. Holds only a keyed hash, never a name or an address."""
    __tablename__ = "login_failures"
    
    id = Column(Integer, primary_key=True)
    key = Column(String, nullable=False, index=True)
    failed_at = Column(Float, nullable=False, index=True)  # Unix time


def get_db():
    """Get database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


if __name__ == "__main__":
    # Initialize database
    init_db()
