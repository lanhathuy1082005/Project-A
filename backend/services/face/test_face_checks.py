"""Run: C:\\venvs\\.venv\\Scripts\\python.exe -m unittest test_face_checks (from this folder)."""
import unittest

from face_checks import combine_spoof, evaluate_faces

RULES = dict(min_size_px=112, min_confidence=0.9, anti_spoofing=True)


def face(w=200, h=220, confidence=0.99, is_real=True, score=0.97):
    return {"facial_area": {"x": 0, "y": 0, "w": w, "h": h}, "confidence": confidence,
            "is_real": is_real, "antispoof_score": score}


class EvaluateFacesTest(unittest.TestCase):
    def test_one_real_face_of_good_size_passes(self):
        result = evaluate_faces([face()], **RULES)
        self.assertTrue(result["ok"])
        self.assertEqual(result["face_size"], 200)

    def test_no_face(self):
        # DeepFace's whole-image placeholder when nothing is found has confidence 0.
        result = evaluate_faces([face(w=640, h=480, confidence=0)], **RULES)
        self.assertEqual((result["ok"], result["reason"]), (False, "no_face"))
        self.assertEqual(evaluate_faces([], **RULES)["reason"], "no_face")

    def test_multiple_faces(self):
        self.assertEqual(evaluate_faces([face(), face()], **RULES)["reason"], "multiple_faces")

    def test_low_confidence_extra_face_is_ignored(self):
        self.assertTrue(evaluate_faces([face(), face(confidence=0.5)], **RULES)["ok"])

    def test_face_too_small_uses_shorter_side(self):
        result = evaluate_faces([face(w=300, h=100)], **RULES)
        self.assertEqual((result["reason"], result["face_size"]), ("face_too_small", 100))

    def test_spoof_and_missing_verdict_fail(self):
        self.assertEqual(evaluate_faces([face(is_real=False)], **RULES)["reason"], "spoof")
        self.assertEqual(evaluate_faces([face(is_real=None)], **RULES)["reason"], "spoof")

    def test_anti_spoofing_off_ignores_verdict(self):
        rules = {**RULES, "anti_spoofing": False}
        self.assertTrue(evaluate_faces([face(is_real=False)], **rules)["ok"])

    def test_both_spoof_models_must_say_real(self):
        self.assertTrue(combine_spoof(True, 0.1, 0.4))
        self.assertTrue(combine_spoof(True, 0.4, 0.4), "at the threshold still real")
        self.assertFalse(combine_spoof(True, 0.41, 0.4), "second model says spoof")
        self.assertFalse(combine_spoof(False, 0.0, 0.4), "MiniFASNet says spoof")
        self.assertTrue(combine_spoof(True, None, 0.4), "second model not installed")
        self.assertFalse(combine_spoof(False, None, 0.4))

    def test_minifasnet_only_decides_on_frontal_frames(self):
        self.assertTrue(combine_spoof(False, 0.1, 0.4, frontal=False, fasnet_score=0.97),
                        "turned: a real face's 'fake' at 0.97 is not enough")
        self.assertFalse(combine_spoof(False, 0.1, 0.4, frontal=False, fasnet_score=0.99),
                         "turned: a photo's 'fake' at 0.99 refuses")
        self.assertFalse(combine_spoof(False, 0.1, 0.4, frontal=True))
        self.assertFalse(combine_spoof(True, 0.9, 0.4, frontal=False), "mn3 still decides on turned frames")

    def test_messages_are_user_facing(self):
        result = evaluate_faces([], **RULES)
        self.assertIn("No face found", result["message"])


if __name__ == "__main__":
    unittest.main()
