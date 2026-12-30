"""
FastAPI application entry point for the UniHub backend.

Run with:  uvicorn app.main:app --port 8084   (from the backend/ directory)
"""
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api.errors import HideUnexpectedErrors, invalid_request
from app.api.routes import applications, auth, costs, exports, latest_results, letters, llm, packages, quiz, recommendations, system, training, universities
from app.costs.records import sample_costs
from app.db.database import init_db
from app.llm.config import warn_if_rephrasing_is_blocked
from app.quiz.v2.data import sample_details
from app.quiz.versions import default_quiz_version

app = FastAPI(title="UniHub API", version="1.0.0")

app.add_exception_handler(RequestValidationError, invalid_request)

# Added before CORS, so CORS is outside it and its headers are on error responses too
app.add_middleware(HideUnexpectedErrors)

# Enable CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173", "http://localhost:8080", "http://localhost:8081", "http://localhost:8082", "http://localhost:8083", "http://localhost:8084"],  # React/Vite defaults
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],  # lets the sign-in page show the wait
)

# Initialize database on startup
@app.on_event("startup")
async def startup_event():
    default_quiz_version()  # an unavailable QUIZ_VERSION must stop the start
    sample_details()  # and so must sample data that is misused
    sample_costs()
    warn_if_rephrasing_is_blocked()
    init_db()


app.include_router(system.router)
app.include_router(auth.router)
app.include_router(quiz.router)
app.include_router(universities.router)
app.include_router(packages.router)
app.include_router(llm.router)
app.include_router(exports.router)
app.include_router(latest_results.router)
app.include_router(applications.router)
app.include_router(training.router)
app.include_router(letters.router)
app.include_router(recommendations.router)
app.include_router(costs.router)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8084)
