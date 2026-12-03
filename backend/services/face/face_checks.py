"""Rules a face image must pass before it is registered or verified.

Pure functions over DeepFace.extract_faces() output, so they are testable without
loading any model. A usable image has exactly one confidently detected face, at
least FACE_MIN_SIZE_PX wide and tall, and (when anti-spoofing is on) judged real.
"""
from typing import Any, Optional


def combine_spoof(fasnet_real: bool, mn3_spoof: Optional[float], mn3_threshold: float,
                  *, frontal: bool = True, fasnet_score: float = 1.0,
                  turned_fake_min: float = 0.98) -> bool:
    """Real only if anti-spoof-mn3's spoof probability (when loaded) is at most the
    threshold, and MiniFASNet agrees: on a frontal frame it must say real; on a turned
    head (where it is trained less) it refuses only when it says fake with confidence
    of at least turned_fake_min. Measured with the demo's phone camera: real turned
    faces got "fake" at 0.74-0.97, photos on a phone screen at 0.989-0.9999."""
    if not fasnet_real and (frontal or fasnet_score >= turned_fake_min):
        return False
    return mn3_spoof is None or mn3_spoof <= mn3_threshold

MESSAGES = {
    "no_face": "No face found. Look straight at the camera in good light.",
    "multiple_faces": "More than one face is in view. Only one person at a time, please.",
    "face_too_small": "Your face is too small in the picture. Move closer to the camera.",
    "spoof": "This looks like a photo or a screen. Please use your real face.",
}


def evaluate_faces(
    faces: list[dict[str, Any]],
    *,
    min_size_px: int,
    min_confidence: float,
    anti_spoofing: bool,
) -> dict[str, Any]:
    # With enforce_detection=False DeepFace returns a whole-image "face" with
    # confidence 0 when nothing is found, so low-confidence entries are dropped.
    detected = [f for f in faces if float(f.get("confidence") or 0) >= min_confidence]
    result: dict[str, Any] = {
        "ok": False,
        "reason": None,
        "message": "",
        "face_count": len(detected),
        "face_size": None,
        "is_real": None,
        "antispoof_score": None,
        "mn3_spoof": None,
        "fasnet_real": None,
    }

    def fail(reason: str) -> dict[str, Any]:
        result.update(reason=reason, message=MESSAGES[reason])
        return result

    if not detected:
        return fail("no_face")
    if len(detected) > 1:
        return fail("multiple_faces")

    face = detected[0]
    area = face.get("facial_area") or {}
    size = int(min(area.get("w", 0), area.get("h", 0)))
    result["face_size"] = size
    if size < min_size_px:
        return fail("face_too_small")

    if anti_spoofing:
        is_real: Optional[bool] = face.get("is_real")
        result["is_real"] = is_real
        score = face.get("antispoof_score")
        result["antispoof_score"] = None if score is None else float(score)
        result["mn3_spoof"] = face.get("mn3_spoof")
        result["fasnet_real"] = face.get("fasnet_real")
        # A missing verdict counts as a failure: never pass an unchecked image.
        if is_real is not True:
            return fail("spoof")

    result.update(ok=True, message="Face looks good.")
    return result
