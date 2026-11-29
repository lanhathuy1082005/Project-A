"""
Face Service — FastAPI + DeepFace
Run: uvicorn face_service:app --host 127.0.0.1 --port 8000

Bind to 127.0.0.1: only the Node backend on this machine should call it
(the scan and face endpoints have no auth of their own).
"""

import os
import base64
import binascii
import logging
from io import BytesIO
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, UnidentifiedImageError

from fastapi            import FastAPI, HTTPException, status
from contextlib import asynccontextmanager
from fastapi.middleware.cors import CORSMiddleware
from pydantic           import BaseModel
from deepface          import DeepFace

if __package__:
    from .scan_service import router as scan_router, load_scan_models
    from .face_checks import evaluate_faces
else:
    from scan_service import router as scan_router, load_scan_models
    from face_checks import evaluate_faces

log = logging.getLogger("uvicorn.error")


# ── Config ────────────────────────────────────────────────────────────────────

FACES_DIR       = Path(os.getenv("FACES_DIR", "reference_faces"))
FACES_DIR.mkdir(exist_ok=True)

ALLOWED_ORIGINS = os.getenv("FACE_CORS_ORIGINS", "http://localhost:3000").split(",")

# Face quality rules for registration and verification (see face_checks.py).
FACE_MIN_SIZE_PX = int(os.getenv("FACE_MIN_SIZE_PX", "112"))          # ArcFace input size
FACE_MIN_DETECTION_CONFIDENCE = float(os.getenv("FACE_MIN_DETECTION_CONFIDENCE", "0.9"))
FACE_ANTI_SPOOFING = os.getenv("FACE_ANTI_SPOOFING", "true").lower() == "true"
FACE_MAX_IMAGE_BYTES = 8 * 1024 * 1024


# ── App ───────────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    DeepFace.build_model("ArcFace")
    if FACE_ANTI_SPOOFING:
        # Loads (and on first run downloads) DeepFace's MiniFASNet weights now,
        # so the first registration does not stall and a failure is visible.
        try:
            from deepface.models.spoofing import FasNet
            FasNet.Fasnet()
        except Exception as error:
            raise RuntimeError(
                "Face anti-spoofing could not be loaded. Fix the error below, or set "
                "FACE_ANTI_SPOOFING=false in backend/.env to run without it."
            ) from error
        log.info("Face anti-spoofing enabled")
    else:
        log.warning("Face anti-spoofing is OFF (FACE_ANTI_SPOOFING=false)")
    # Fails startup on a missing checkpoint or a class map that does not match it.
    load_scan_models()
    yield


app = FastAPI(title="Face Service", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins     = ALLOWED_ORIGINS,
    allow_credentials = True,
    allow_methods     = ["*"],
    allow_headers     = ["*"],
)


# ── DTOs ─────────────────────────────────────────────────────────────────────

class VerifyRequest(BaseModel):
    user_id:    str
    image_b64:  str   # base64-encoded JPEG/PNG from AuthService


class VerifyResponse(BaseModel):
    verified:  bool
    distance:  float
    threshold: float


class FaceCheckRequest(BaseModel):
    image_b64: str


class FaceCheckResponse(BaseModel):
    ok:              bool
    reason:          Optional[str]   # no_face | multiple_faces | face_too_small | spoof
    message:         str             # safe to show to the user
    face_count:      int
    face_size:       Optional[int]
    is_real:         Optional[bool]
    antispoof_score: Optional[float]


def decode_face_image(image_b64: str) -> np.ndarray:
    """base64 (optionally a data: URL) -> BGR array as DeepFace expects."""
    if image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[-1]
    try:
        raw = base64.b64decode("".join(image_b64.split()), validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "image_b64 is not valid base64")
    if len(raw) > FACE_MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Face image is too large")
    try:
        with Image.open(BytesIO(raw)) as image:
            rgb = np.asarray(image.convert("RGB"))
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "image_b64 is not an image")
    return rgb[:, :, ::-1].copy()


def check_face(image: np.ndarray) -> dict[str, Any]:
    faces = DeepFace.extract_faces(
        img_path=image,
        detector_backend=FaceService.DETECTOR,
        enforce_detection=False,
        align=True,
        anti_spoofing=FACE_ANTI_SPOOFING,
    )
    result = evaluate_faces(
        faces,
        min_size_px=FACE_MIN_SIZE_PX,
        min_confidence=FACE_MIN_DETECTION_CONFIDENCE,
        anti_spoofing=FACE_ANTI_SPOOFING,
    )
    log.info("[face] check ok=%s reason=%s faces=%s size=%s real=%s score=%s",
             result["ok"], result["reason"], result["face_count"], result["face_size"],
             result["is_real"], result["antispoof_score"])
    return result


def require_good_face(image: np.ndarray) -> None:
    """422 with {reason, message} unless the image passes every face rule."""
    result = check_face(image)
    if not result["ok"]:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            {"reason": result["reason"], "message": result["message"]},
        )


# ── FaceService class ─────────────────────────────────────────────────────────

class FaceService:
    MODEL     = "ArcFace"
    DETECTOR  = "mtcnn"
    THRESHOLD = 0.50       # maximum distance to be considered match

    # ── File helpers ──────────────────────────────────────────────────────────

    @staticmethod
    def face_path(user_id: str) -> Path:
        return FACES_DIR / f"{user_id}.jpg"

    # ── Core verify ───────────────────────────────────────────────────────────

    @classmethod
    def verify(cls, probe: np.ndarray, user_id: str) -> VerifyResponse:
        ref = cls.face_path(user_id)
        if not ref.exists():
            raise FileNotFoundError(f"Face likely not registered for: {user_id}")

        # The probe already passed require_good_face (one real face, big enough).
        result = DeepFace.verify(
            img1_path        = probe,
            img2_path        = str(ref),
            model_name       = cls.MODEL,
            detector_backend = cls.DETECTOR,
            enforce_detection= False,
            align            = True,
        )
        return VerifyResponse(
            verified  = result["verified"] and result["distance"] < cls.THRESHOLD,
            distance  = round(result["distance"], 2),
            threshold = cls.THRESHOLD,
        )


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {"status": "ok", "faces_dir": str(FACES_DIR), "anti_spoofing": FACE_ANTI_SPOOFING}


@app.post("/face/check", response_model=FaceCheckResponse)
def face_check(req: FaceCheckRequest):
    """
    Checks a face image against the registration rules. Always 200; `ok` and
    `reason` say whether it passed. Called by Express before saving a registration.
    """
    return check_face(decode_face_image(req.image_b64))


@app.post("/face/verify", response_model=VerifyResponse)
def verify_face(req: VerifyRequest):
    """
    Get base64 + user_id, return verification results.
    Called from Express when student does attendance check. The probe must pass
    the same face rules as registration, otherwise 422 {reason, message}.
    """
    probe = decode_face_image(req.image_b64)
    require_good_face(probe)
    try:
        return FaceService.verify(probe=probe, user_id=req.user_id)

    except HTTPException:
        raise
    except FileNotFoundError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e))
    except Exception as e:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, f"Server error: {e}")


app.include_router(scan_router)
