"""Error responses without personal data or internals, and logging of unexpected errors.

See docs/decisions/0009-login-limits-and-errors.md.
"""
import logging
import traceback
from pathlib import Path

from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from starlette.requests import Request
from starlette.responses import JSONResponse

logger = logging.getLogger(__name__)

APP_DIR = str(Path(__file__).resolve().parents[1])


def _location(error: Exception) -> str:
    """Where the error came from: the last frame in the app's own code, if there is one."""
    frames = [(f.f_code.co_filename, line) for f, line in traceback.walk_tb(error.__traceback__)]
    own = [frame for frame in frames[1:] if frame[0].startswith(APP_DIR)]
    filename, line = (own or frames)[-1]
    return f"{Path(filename).name}:{line}"


class HideUnexpectedErrors:
    """ASGI middleware. Must be inside the CORS middleware, so the response gets its headers.

    An exception handler for Exception would not do: Starlette raises the error again after
    it, and the server then logs a traceback that can hold SQL parameters.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        started = False

        async def observed_send(message):
            nonlocal started
            started = True
            await send(message)

        try:
            await self.app(scope, receive, observed_send)
        except Exception as error:
            # The error's text and the real URL can hold personal data, so log neither.
            logger.error(
                "Unexpected %s in %s %s at %s", type(error).__name__, scope["method"],
                getattr(scope.get("route"), "path", "(no route)"), _location(error),
            )
            if not started:
                response = JSONResponse(
                    {"detail": "Something went wrong. Please try again."}, status_code=500
                )
                await response(scope, receive, send)


async def invalid_request(_request: Request, error: RequestValidationError) -> JSONResponse:
    """FastAPI's 422, without the values from the request, which can be answers or passwords."""
    details = [{key: item[key] for key in ("type", "loc", "msg")} for item in error.errors()]
    return JSONResponse({"detail": jsonable_encoder(details)}, status_code=422)
