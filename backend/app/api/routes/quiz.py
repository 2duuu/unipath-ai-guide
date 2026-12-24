"""Quiz endpoints: questions, submissions, saved attempts and feedback."""
from contextlib import closing
from datetime import datetime

from typing import Annotated, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Response

from app.api.dependencies import (
    NO_STORE,
    get_account_id,
    get_optional_account_id,
    get_quiz_profile_id,
)
from app.api.schemas import (
    ExtendedQuizSubmission,
    FeedbackRequest,
    FullQuizResponse,
    InitialMatchResponse,
    InitialQuizSubmission,
    QuestionResponse,
    SaveQuizAttemptRequest,
)
from app.api.serializers import (
    serialize_comparison_programs,
    serialize_program_match,
    serialize_university_match,
)
from app.core.security import (
    create_quiz_profile_token,
    create_results_snapshot,
    get_current_user_id,
)
from app.db.database import (
    QuizResultDB,
    SavedQuizAttemptDB,
    SessionLocal,
    StudentProfileDB,
)
from app.db.persistence import save_feedback, save_profile_to_db
from app.domain.models import (
    CareerFocus,
    FieldOfInterest,
    LearningStyle,
    LocationPreference,
    UserProfile,
)
from app.matching.comparison import SCHEMA_VERSION, SCORING_VERSION
from app.matching.engine import MatchingEngine
from app.matching.refined_engine import RefinedMatchingEngine
from app.quiz.extended import ExtendedInterviewSystem
from app.quiz.initial import InterviewSystem
from app.quiz.translations import localize_questions, resolve_language

router = APIRouter()

QuizId = Annotated[int, Path(ge=1, le=2**63 - 1)]

# Programs shown on the full quiz's results page; paid exports hold all of them.
SHOWN_PROGRAMS = 10


def shown_comparison(results: dict) -> dict:
    """The part of a snapshot's results that the site shows."""
    programs = results["programs"]
    return {
        "schema_version": results["schema_version"],
        "scoring_version": results["scoring_version"],
        "total": len(programs),
        "programs": programs[:SHOWN_PROGRAMS],
    }


def quiz_attempt_label(quiz_type: str) -> str:
    """User-visible English label for a saved quiz attempt."""
    return "Quick quiz" if quiz_type == "initial" else "Full quiz"


@router.get("/api/quiz/results")
async def get_user_quiz_results(user_id: int = Depends(get_current_user_id)):
    """Get all quiz results for the current user."""
    db = SessionLocal()
    try:
        results = db.query(QuizResultDB).filter(
            QuizResultDB.student_profile_id == user_id
        ).order_by(QuizResultDB.created_at.desc()).all()
        
        return {
            "quiz_results": [
                {
                    "id": result.id,
                    "quiz_type": result.quiz_type,
                    "main_match_field": result.main_match_field,
                    "compatibility_score": result.compatibility_score,
                    "description": result.description,
                    "matched_universities": result.matched_universities,
                    "matched_programs": result.matched_programs,
                    "created_at": result.created_at,
                }
                for result in results
            ]
        }
    finally:
        db.close()


@router.get("/api/quiz/attempts")
async def get_user_quiz_attempts(user_id: int = Depends(get_current_user_id)):
    """Get all saved quiz attempts for the current user."""
    db = SessionLocal()
    try:
        attempts = db.query(SavedQuizAttemptDB).filter(
            SavedQuizAttemptDB.student_profile_id == user_id
        ).order_by(SavedQuizAttemptDB.created_at.desc()).all()
        
        return {
            "quiz_attempts": [
                {
                    "id": attempt.id,
                    "quiz_label": attempt.quiz_label,
                    "quiz_type": attempt.quiz_type,
                    "num_questions": attempt.num_questions,
                    "main_match": attempt.main_match,
                    "score_percentage": attempt.score_percentage,
                    "matched_universities": attempt.matched_universities,
                    "created_at": attempt.created_at,
                }
                for attempt in attempts
            ]
        }
    finally:
        db.close()


@router.post("/api/quiz/save-attempt")
async def save_quiz_attempt(
    request: SaveQuizAttemptRequest, account_id: int = Depends(get_account_id)
):
    """Save a quiz attempt to the signed-in user's history."""
    db = SessionLocal()
    try:
        # Determine label based on quiz type
        label = quiz_attempt_label(request.quiz_type)
        
        # Create saved quiz attempt
        saved_attempt = SavedQuizAttemptDB(
            student_profile_id=account_id,
            quiz_label=label,
            quiz_type=request.quiz_type,
            num_questions=request.num_questions,
            main_match=request.main_match,
            score_percentage=request.score_percentage,
            matched_universities=request.matched_universities,
            quiz_answers=request.quiz_answers,
            created_at=datetime.utcnow().isoformat(),
            updated_at=datetime.utcnow().isoformat()
        )
        
        db.add(saved_attempt)
        db.commit()
        
        return {
            "success": True,
            "message": f"{label} saved successfully",
            "attempt_id": saved_attempt.id
        }
    finally:
        db.close()


def _delete_saved_quiz(table, other_table, quiz_id: int, account_id: int) -> None:
    """Delete one of the account's quizzes, with the second copy that a quick quiz has."""
    db = SessionLocal()
    try:
        quiz = db.query(table).filter(table.id == quiz_id, table.student_profile_id == account_id).first()
        if quiz is None:
            raise HTTPException(404, "Quiz not found", headers=NO_STORE)
        if quiz.quiz_type == "initial" and quiz.quiz_answers is not None:
            others = db.query(other_table).filter(
                other_table.student_profile_id == account_id, other_table.quiz_type == "initial")
            copies = [other for other in others if other.quiz_answers == quiz.quiz_answers]
            if copies:
                db.delete(min(copies, key=lambda copy: _seconds_apart(copy.created_at, quiz.created_at)))
        db.delete(quiz)
        db.commit()
    finally:
        db.close()


def _seconds_apart(first: Optional[str], second: Optional[str]) -> float:
    try:
        return abs((datetime.fromisoformat(first) - datetime.fromisoformat(second)).total_seconds())
    except (TypeError, ValueError):  # a row without a usable date
        return float("inf")


@router.delete("/api/quiz/attempts/{quiz_id}")
def delete_quiz_attempt(quiz_id: QuizId, response: Response, account_id: int = Depends(get_account_id)):
    """Delete a quiz from the signed-in user's history."""
    _delete_saved_quiz(SavedQuizAttemptDB, QuizResultDB, quiz_id, account_id)
    response.headers.update(NO_STORE)
    return {"deleted": True}


@router.delete("/api/quiz/results/{quiz_id}")
def delete_quiz_result(quiz_id: QuizId, response: Response, account_id: int = Depends(get_account_id)):
    """Delete one of the signed-in user's quiz results."""
    _delete_saved_quiz(QuizResultDB, SavedQuizAttemptDB, quiz_id, account_id)
    response.headers.update(NO_STORE)
    return {"deleted": True}


def _set_language_headers(response: Response, language: str) -> None:
    response.headers["Content-Language"] = language
    response.headers["Vary"] = "Accept-Language"


@router.get("/api/questions/initial", response_model=QuestionResponse)
async def get_initial_questions(response: Response, accept_language: Optional[str] = Header(None)):
    """Get initial quiz questions in the language from the Accept-Language header."""
    language = resolve_language(accept_language)
    interview = InterviewSystem()
    questions = localize_questions(interview.get_interview_questions(), language)
    _set_language_headers(response, language)
    return {"questions": questions}


@router.post("/api/submit/initial", response_model=InitialMatchResponse)
async def submit_initial_quiz(
    submission: InitialQuizSubmission,
    response: Response,
    account_id: Optional[int] = Depends(get_optional_account_id),
):
    """
    Submit initial quiz answers and get university matches.
    Returns profile_id, a token for the full quiz and feedback, and university matches.
    If user is authenticated, saves quiz result to database.
    """
    db = SessionLocal()
    try:
        interview = InterviewSystem()
        
        # Process each answer
        for answer in submission.answers:
            # Format answer based on type - convert arrays to comma-separated strings
            if isinstance(answer.answer, list):
                formatted_answer = ','.join(str(a) for a in answer.answer)
            else:
                formatted_answer = str(answer.answer)
            
            interview.process_response(answer.question_id, formatted_answer)
        
        profile = interview.get_profile()
        
        # Get university matches - top 3 only
        with closing(MatchingEngine()) as matcher:
            matches = matcher.find_matches(profile, limit=3)
        
        # Extract university names for DB storage
        university_names = [match.university.name for match in matches]
        
        # Save profile to database
        profile_id = save_profile_to_db(db, profile, university_names)
        
        # Anonymous quizzes are not added to any account's history
        if account_id is not None:
            main_match = matches[0] if matches else None
            quiz_result = QuizResultDB(
                student_profile_id=account_id,
                quiz_type="initial",
                main_match_field=main_match.university.name if main_match else "N/A",
                compatibility_score=main_match.match_score if main_match else 0,
                description=main_match.reasoning if main_match else "No matches found",
                matched_universities=university_names,
                quiz_answers=dict((answer.question_id, answer.answer) for answer in submission.answers),
                created_at=datetime.utcnow().isoformat(),
                updated_at=datetime.utcnow().isoformat()
            )
            db.add(quiz_result)
        db.commit()
        
        # Serialize matches
        serialized_matches = [serialize_university_match(m) for m in matches]
        response.headers.update(NO_STORE)
        
        return {
            "profile_id": profile_id,
            "profile_token": create_quiz_profile_token(profile_id),
            "match_type": "university",
            "matches": serialized_matches
        }
    finally:
        db.close()


@router.get("/api/questions/extended")
async def get_extended_questions(
    response: Response,
    profile_id: int = Depends(get_quiz_profile_id),
    accept_language: Optional[str] = Header(None),
):
    """
    Get extended quiz questions (12-13 questions).
    Note: The extended questions adapt based on the user's initial profile.
    """
    # Load profile from database
    db = SessionLocal()
    try:
        student = db.query(StudentProfileDB).filter(StudentProfileDB.id == profile_id).first()
        if not student:
            raise HTTPException(status_code=404, detail="Profile not found")
        
        # Reconstruct UserProfile
        profile = UserProfile()
        profile.name = student.name
        profile.age = student.age
        profile.gpa = student.gpa
        
        # Restore preferences dictionary
        profile.preferences = {}
        if student.program_duration:
            profile.preferences['program_duration'] = student.program_duration
        if student.language_preference:
            profile.preferences['language_preference'] = student.language_preference
        
        # Parse fields_of_interest
        if student.fields_of_interest:
            # fields_of_interest is stored as JSON list, not string
            fields = student.fields_of_interest if isinstance(student.fields_of_interest, list) else []
            profile.fields_of_interest = [FieldOfInterest(f) for f in fields if f]
        
    finally:
        db.close()
    
    # Initialize extended interview
    with closing(ExtendedInterviewSystem(profile)) as extended:
        # Get extended questions and course interest questions
        extended_questions = extended.get_extended_questions()
        course_questions = extended.get_course_interest_questions(max_courses=10)
    all_questions = extended_questions + course_questions

    language = resolve_language(accept_language)
    _set_language_headers(response, language)
    return {"questions": localize_questions(all_questions, language)}


@router.post("/api/submit/extended", response_model=FullQuizResponse)
async def submit_extended_quiz(
    submission: ExtendedQuizSubmission, profile_id: int = Depends(get_quiz_profile_id)
):
    """
    Submit extended quiz answers and get refined program matches.
    Returns the best program matches, their comparison data and a signed snapshot of all
    matches for exports (docs/contracts.md).
    """
    # Load profile from database
    db = SessionLocal()
    try:
        student = db.query(StudentProfileDB).filter(StudentProfileDB.id == profile_id).first()
        if not student:
            raise HTTPException(status_code=404, detail="Profile not found")
        
        # Reconstruct UserProfile
        profile = UserProfile()
        profile.name = student.name
        profile.age = student.age
        profile.gpa = student.gpa
        profile.budget_max = student.budget_max_eur  # Restore budget from database
        
        # Restore preferences dictionary
        profile.preferences = {}
        if student.program_duration:
            profile.preferences['program_duration'] = student.program_duration
        if student.language_preference:
            profile.preferences['language_preference'] = student.language_preference
        
        # Parse enums
        if student.fields_of_interest:
            # fields_of_interest is stored as JSON list, not string
            fields = student.fields_of_interest if isinstance(student.fields_of_interest, list) else []
            profile.fields_of_interest = [FieldOfInterest(f) for f in fields if f]
        
        if student.career_focus:
            profile.career_focus = CareerFocus(student.career_focus)
        if student.learning_style:
            profile.learning_style = LearningStyle(student.learning_style)
        if student.location_preference:
            profile.location_preference = LocationPreference(student.location_preference)
    finally:
        db.close()
    
    # Initialize extended interview with existing profile
    with closing(ExtendedInterviewSystem(profile)) as extended:
        # Process extended answers
        for answer in submission.answers:
            # Format answer based on type - convert arrays to comma-separated strings
            if isinstance(answer.answer, list):
                formatted_answer = ','.join(str(a) for a in answer.answer)
            else:
                formatted_answer = str(answer.answer)
        
            extended.process_response(answer.question_id, formatted_answer)
    
    # Get refined profile (access attribute directly, not a method)
    refined_profile = extended.extended_profile
    
    # Get program-level matches
    with closing(RefinedMatchingEngine()) as matcher:
        matches = matcher.find_program_matches(profile, refined_profile, limit=None)
    
    programs = serialize_comparison_programs(matches)
    versions = {"schema_version": SCHEMA_VERSION, "scoring_version": SCORING_VERSION}
    
    return {
        "profile_id": profile_id,
        "match_type": "program",
        "matches": [serialize_program_match(m) for m in matches[:SHOWN_PROGRAMS]],
        "comparison": shown_comparison({**versions, "programs": programs}),
        "snapshot": create_results_snapshot({**versions, "programs": programs}),
    }


@router.post("/api/feedback")
async def submit_feedback(
    feedback: FeedbackRequest, profile_id: int = Depends(get_quiz_profile_id)
):
    """Submit user feedback for recommendations."""
    # Validate rating
    if feedback.rating < 1 or feedback.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
    
    # Save feedback
    save_feedback(
        profile_id,
        feedback.rating,
        feedback.helpful,
        feedback.comments
    )
    
    return {"status": "success", "message": "Feedback submitted successfully"}
