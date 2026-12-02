import json
import pathlib
import sys

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))

import llm_director
from main import app

client = TestClient(app)


def _mock_llm(handler):
    return lambda timeout=15.0: httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_tts_voices_catalog():
    r = client.get("/api/v1/tts/voices")
    assert r.status_code == 200
    body = r.json()
    assert len(body["voices"]) >= 8
    ids = {v["voiceId"] for v in body["voices"]}
    assert "zh-TW-HsiaoChenNeural" in ids
    assert "zh-TW-YunJheNeural" in ids


def test_llm_config_and_missing_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    r = client.get("/api/v1/llm/config")
    assert r.status_code == 200
    assert r.json()["enabled"] is False
    assert r.json()["defaultModel"] == "gemini-2.5-flash-lite"

    r2 = client.post(
        "/api/v1/llm/direct",
        json={"target_sentences": [{"id": "s0", "index": 0, "text": "你好"}]},
    )
    assert r2.status_code == 503
    assert r2.json()["detail"]["code"] == "ERR_LLM_NOT_CONFIGURED"


def test_llm_direct_anchors_sentences_and_discovers_new_character(monkeypatch):
    seen = {}

    def handler(req: httpx.Request):
        seen["url"] = str(req.url)
        seen["key"] = req.headers.get("x-goog-api-key")
        seen["body"] = json.loads(req.content)
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {
                                        "newCharacters": [
                                            {
                                                "id": "char_lin",
                                                "name": "林默",
                                                "aliases": ["小默"],
                                                "gender": "male",
                                                "ageGroup": "youth",
                                                "personality": "冷靜理性",
                                            }
                                        ],
                                        "segments": [
                                            {
                                                "sentenceId": "chap_0_s0",
                                                "speakerId": "char_lin",
                                                "isNewCharacter": True,
                                                "textSlice": "「別動，有人來了。」",
                                                "emotion": "whisper",
                                                "intensity": 2,
                                                "pauseAfterMs": 350,
                                            },
                                            {
                                                "sentenceId": "chap_0_s0",
                                                "speakerId": "char_narrator",
                                                "isNewCharacter": False,
                                                "textSlice": "林默壓低聲音說道。",
                                                "emotion": "nervous",
                                                "intensity": 1,
                                                "pauseAfterMs": 400,
                                            },
                                            # Omit textSlice on chap_0_s1 -> reuses original text verbatim
                                            {
                                                "sentenceId": "chap_0_s1",
                                                "speakerId": "char_narrator",
                                                "emotion": "neutral",
                                                "intensity": 1,
                                                "pauseAfterMs": 700,
                                            },
                                        ],
                                    }
                                )
                            }
                        ]
                    }
                }
            ],
            "usageMetadata": {"promptTokenCount": 420, "candidatesTokenCount": 95},
        }
        return httpx.Response(200, json=payload)

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(llm_director, "make_llm_client", _mock_llm(handler))

    r = client.post(
        "/api/v1/llm/direct",
        headers={"X-Gemini-Api-Key": "byok-key-123"},
        json={
            "context_paragraphs": ["窗外下著大雨。"],
            "target_sentences": [
                {"id": "chap_0_s0", "index": 0, "text": "「別動，有人來了。」林默壓低聲音說道。"},
                {"id": "chap_0_s1", "index": 1, "text": "走廊裡傳來急促的腳步聲。"},
                # Intentionally omitted by Gemini -> must get safe narrator fallback!
                {"id": "chap_0_s2", "index": 2, "text": "門把緩緩轉動。"},
            ],
            "characters": [],
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert seen["key"] == "byok-key-123"
    assert "gemini-2.5-flash-lite:generateContent" in seen["url"]
    assert seen["body"]["generationConfig"]["thinkingConfig"] == {"thinkingBudget": 0}

    assert len(body["newCharacters"]) == 1
    assert body["newCharacters"][0]["id"] == "char_lin"

    segs = body["segments"]
    assert len(segs) == 4
    assert segs[0]["speakerId"] == "char_lin"
    assert segs[0]["emotion"] == "whisper"
    assert segs[0]["startOffset"] == 0 and segs[0]["endOffset"] == 10
    assert segs[1]["speakerId"] == "char_narrator"
    assert segs[1]["startOffset"] == 10
    assert segs[2]["cleanText"] == "走廊裡傳來急促的腳步聲。"
    assert segs[3]["sentenceId"] == "chap_0_s2"
    assert segs[3]["speakerId"] == "char_narrator"
    assert segs[3]["cleanText"] == "門把緩緩轉動。"


def test_llm_cast_extracts_characters(monkeypatch):
    def handler(req: httpx.Request):
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {
                                        "characters": [
                                            {"name": "旁白", "gender": "neutral", "ageGroup": "adult"},
                                            {"name": "蘇晴", "aliases": ["晴晴"], "gender": "female", "ageGroup": "youth", "personality": "機敏果斷"},
                                            {"name": "周老", "aliases": [], "gender": "male", "ageGroup": "elder", "personality": "沉穩寡言"},
                                        ]
                                    }
                                )
                            }
                        ]
                    }
                }
            ]
        }
        return httpx.Response(200, json=payload)

    monkeypatch.setenv("GEMINI_API_KEY", "srv-key")
    monkeypatch.setattr(llm_director, "make_llm_client", _mock_llm(handler))

    r = client.post("/api/v1/llm/cast", json={"sample_text": "這是一段包含蘇晴與周老對話的長篇小說節錄內容。" * 3})
    assert r.status_code == 200
    chars = r.json()["characters"]
    assert len(chars) == 2  # narrator filtered out
    assert chars[0]["id"] == "char_01" and chars[0]["name"] == "蘇晴"
    assert chars[1]["id"] == "char_02" and chars[1]["ageGroup"] == "elder"


def test_acsm_disabled_in_public_saas_mode(monkeypatch):
    monkeypatch.setenv("ENABLE_ACSM", "false")
    r = client.post("/api/v1/acsm/fulfill", files={"file": ("a.acsm", b"<x/>")})
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "ERR_ACSM_DISABLED"
