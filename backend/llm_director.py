"""Gemini LLM Director & Voice Casting service for multi-character audiobooks."""

from __future__ import annotations

import json
import logging
import os
import re
from difflib import SequenceMatcher
from typing import Literal

import httpx
from pydantic import BaseModel, Field

logger = logging.getLogger("llm-director")

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

EmotionType = Literal[
    "neutral",
    "sad",
    "angry",
    "excited",
    "whisper",
    "nervous",
    "sarcastic",
    "tender",
]

VALID_EMOTIONS: set[str] = {
    "neutral",
    "sad",
    "angry",
    "excited",
    "whisper",
    "nervous",
    "sarcastic",
    "tender",
}

GenderType = Literal["male", "female", "neutral"]
AgeGroupType = Literal["child", "youth", "adult", "elder"]

# Curated multi-role Edge-TTS voice catalog (zh-TW / zh-CN / en-US)
EDGE_VOICE_CATALOG: list[dict[str, str]] = [
    {"voiceId": "zh-TW-HsiaoChenNeural", "label": "曉臻 (台灣女聲·旁白)", "locale": "zh-TW", "gender": "female", "ageGroup": "adult", "roleHint": "narrator"},
    {"voiceId": "zh-TW-YunJheNeural", "label": "雲哲 (台灣男聲·旁白)", "locale": "zh-TW", "gender": "male", "ageGroup": "adult", "roleHint": "narrator"},
    {"voiceId": "zh-TW-HsiaoYuNeural", "label": "曉雨 (台灣女聲·溫柔)", "locale": "zh-TW", "gender": "female", "ageGroup": "youth", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-XiaoxiaoNeural", "label": "曉曉 (溫潤女聲)", "locale": "zh-CN", "gender": "female", "ageGroup": "adult", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-XiaoyiNeural", "label": "曉伊 (少女/活潑)", "locale": "zh-CN", "gender": "female", "ageGroup": "youth", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-YunxiNeural", "label": "雲希 (青年男聲)", "locale": "zh-CN", "gender": "male", "ageGroup": "youth", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-YunjianNeural", "label": "雲健 (沉穩男聲)", "locale": "zh-CN", "gender": "male", "ageGroup": "adult", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-YunyangNeural", "label": "雲揚 (成熟/敘事男聲)", "locale": "zh-CN", "gender": "male", "ageGroup": "elder", "roleHint": "dialogue"},
    {"voiceId": "zh-CN-YunxiaNeural", "label": "雲夏 (少年/童聲)", "locale": "zh-CN", "gender": "male", "ageGroup": "child", "roleHint": "dialogue"},
    {"voiceId": "zh-HK-HiuGaaiNeural", "label": "曉佳 (粵語女聲)", "locale": "zh-HK", "gender": "female", "ageGroup": "adult", "roleHint": "dialogue"},
    {"voiceId": "en-US-AvaNeural", "label": "Ava (EN Female)", "locale": "en-US", "gender": "female", "ageGroup": "adult", "roleHint": "narrator"},
    {"voiceId": "en-US-AndrewNeural", "label": "Andrew (EN Male)", "locale": "en-US", "gender": "male", "ageGroup": "adult", "roleHint": "narrator"},
    {"voiceId": "en-US-EmmaNeural", "label": "Emma (EN Youth Female)", "locale": "en-US", "gender": "female", "ageGroup": "youth", "roleHint": "dialogue"},
    {"voiceId": "en-US-BrianNeural", "label": "Brian (EN Male Calm)", "locale": "en-US", "gender": "male", "ageGroup": "elder", "roleHint": "dialogue"},
]


class CharacterSummary(BaseModel):
    id: str
    name: str
    aliases: list[str] = Field(default_factory=list)
    gender: GenderType = "neutral"
    ageGroup: AgeGroupType = "adult"
    personality: str = ""


class TargetSentence(BaseModel):
    id: str
    index: int
    text: str


class DirectRequest(BaseModel):
    context_paragraphs: list[str] = Field(default_factory=list, max_length=5)
    target_sentences: list[TargetSentence] = Field(min_length=1, max_length=50)
    characters: list[CharacterSummary] = Field(default_factory=list, max_length=60)
    model: str | None = None


class CastRequest(BaseModel):
    sample_text: str = Field(min_length=10, max_length=12000)
    max_characters: int = Field(8, ge=1, le=20)
    model: str | None = None


def gemini_api_key(override: str | None = None) -> str:
    if override and override.strip():
        return override.strip()
    return os.getenv("GEMINI_API_KEY", "").strip()


def gemini_default_model() -> str:
    return os.getenv("GEMINI_DEFAULT_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL


def make_llm_client(timeout: float = 15.0) -> httpx.AsyncClient:
    """Factory for httpx AsyncClient (overridable in unit tests)."""
    return httpx.AsyncClient(timeout=timeout)


DIRECT_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "newCharacters": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "id": {"type": "STRING"},
                    "name": {"type": "STRING"},
                    "aliases": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "gender": {"type": "STRING", "enum": ["male", "female", "neutral"]},
                    "ageGroup": {"type": "STRING", "enum": ["child", "youth", "adult", "elder"]},
                    "personality": {"type": "STRING"},
                },
                "required": ["id", "name", "gender", "ageGroup"],
            },
        },
        "segments": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "sentenceId": {"type": "STRING"},
                    "speakerId": {"type": "STRING"},
                    "isNewCharacter": {"type": "BOOLEAN"},
                    "textSlice": {"type": "STRING"},
                    "emotion": {
                        "type": "STRING",
                        "enum": sorted(VALID_EMOTIONS),
                    },
                    "intensity": {"type": "INTEGER"},
                    "pauseAfterMs": {"type": "INTEGER"},
                },
                "required": ["sentenceId", "speakerId", "emotion", "intensity", "pauseAfterMs"],
            },
        },
    },
    "required": ["segments"],
}

CAST_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "characters": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "name": {"type": "STRING"},
                    "aliases": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "gender": {"type": "STRING", "enum": ["male", "female", "neutral"]},
                    "ageGroup": {"type": "STRING", "enum": ["child", "youth", "adult", "elder"]},
                    "personality": {"type": "STRING"},
                },
                "required": ["name", "gender", "ageGroup"],
            },
        }
    },
    "required": ["characters"],
}

DIRECT_SYSTEM_PROMPT = """你是一位專業有聲書配音導演。你的任務是為目標段落中的每一個句子分配說話者(speakerId)、情緒(emotion)、強度(intensity 1~3)與句尾停頓毫秒數(pauseAfterMs)。

嚴格規則：
1. 每個目標句子都必須對應至少一個 segment，使用輸入提供的 sentenceId，嚴禁漏句、合併不同 sentenceId 或改寫原文。
2. 敘述與描寫一律指派 speakerId = "char_narrator"。引號「」『』""內的對話請根據前文脈絡與已知角色表判斷說話者。
3. 若出現角色表以外的新說話角色，請在 newCharacters 列出（id 格式如 "char_new_1"，不可與現有 id 重複），並在 segment 標註 isNewCharacter=true。
4. 節省輸出規則：若整句只有一位說話者，請省略 textSlice 或留空字串 ""（系統會自動沿用原文）。只有在「單一句子內同時包含對話與旁白」時，才拆成多個 segment 並填入逐字精確的 textSlice 原文子字串。
5. pauseAfterMs 建議：一般句 180~280，對話切換 350~450，段落最後一句 650~850。
6. 僅輸出符合 JSON Schema 的 JSON，不得包含額外說明文字。"""

CAST_SYSTEM_PROMPT = """你是一位專業有聲書選角導演。請從提供的書籍節錄中，辨識出主要出場角色（不包含旁白，旁白由系統自動建立）。
請提取每個角色的主要名稱、別名/代稱、性別(male/female/neutral)、年齡層(child/youth/adult/elder)與 15 字以內的性格簡述。
僅輸出符合 JSON Schema 的 JSON。"""


def build_direct_user_prompt(req: DirectRequest) -> str:
    char_lines = []
    for c in req.characters:
        aliases = f"（別名：{', '.join(c.aliases)}）" if c.aliases else ""
        pers = f"｜{c.personality}" if c.personality else ""
        char_lines.append(f"- {c.id}: {c.name}{aliases} [{c.gender}/{c.ageGroup}]{pers}")
    if not any(c.id == "char_narrator" for c in req.characters):
        char_lines.insert(0, "- char_narrator: 旁白 [neutral/adult]")

    ctx_block = "\n".join(f"[前文 {i + 1}] {p}" for i, p in enumerate(req.context_paragraphs[-3:]))
    if not ctx_block:
        ctx_block = "（無前文）"

    target_block = "\n".join(f'- sentenceId="{s.id}": {s.text}' for s in req.target_sentences)

    return (
        f"## 已知角色表\n"
        f"{chr(10).join(char_lines)}\n\n"
        f"## 前文脈絡（唯讀，請勿為前文產生 segment）\n"
        f"{ctx_block}\n\n"
        f"## 目標段落句子（請依序為每個 sentenceId 產生 segment）\n"
        f"{target_block}"
    )


def _locate_slice(full_text: str, text_slice: str, search_from: int = 0) -> tuple[int, int]:
    """Locate text_slice inside full_text starting from search_from, with fuzzy fallback."""
    if not text_slice:
        return 0, len(full_text)
    idx = full_text.find(text_slice, search_from)
    if idx != -1:
        return idx, idx + len(text_slice)
    idx = full_text.find(text_slice)
    if idx != -1:
        return idx, idx + len(text_slice)

    # Strip quotes/whitespace fallback
    stripped = text_slice.strip()
    if stripped:
        idx = full_text.find(stripped, search_from)
        if idx != -1:
            return idx, idx + len(stripped)

    # Fuzzy match window fallback (similar to Levenshtein alignment)
    window_len = min(len(full_text), max(1, len(text_slice)))
    best_ratio = 0.0
    best_span = (search_from, min(len(full_text), search_from + window_len))
    max_start = max(search_from, len(full_text) - window_len)
    for start in range(search_from, max_start + 1):
        cand = full_text[start : start + window_len]
        ratio = SequenceMatcher(None, cand, text_slice).ratio()
        if ratio > best_ratio:
            best_ratio = ratio
            best_span = (start, start + window_len)
    if best_ratio >= 0.55:
        return best_span
    return 0, len(full_text)


def _clean_gender(val: str | None) -> str:
    return val if val in ("male", "female", "neutral") else "neutral"


def _clean_age(val: str | None) -> str:
    return val if val in ("child", "youth", "adult", "elder") else "adult"


def normalize_directed_result(req: DirectRequest, raw: dict) -> dict:
    """Validate & anchor LLM segments to input TargetSentences; guarantee zero skipped sentences."""
    sentence_map = {s.id: s for s in req.target_sentences}
    known_ids = {c.id for c in req.characters} | {"char_narrator"}

    new_chars: list[dict] = []
    seen_new_ids: set[str] = set()
    for nc in raw.get("newCharacters") or []:
        cid = str(nc.get("id") or "").strip()
        name = str(nc.get("name") or "").strip()
        if not cid or not name or cid in known_ids or cid in seen_new_ids:
            continue
        seen_new_ids.add(cid)
        known_ids.add(cid)
        new_chars.append(
            {
                "id": cid,
                "name": name,
                "aliases": [str(a).strip() for a in (nc.get("aliases") or []) if str(a).strip()],
                "gender": _clean_gender(nc.get("gender")),
                "ageGroup": _clean_age(nc.get("ageGroup")),
                "personality": str(nc.get("personality") or "").strip()[:80],
            }
        )

    grouped: dict[str, list[dict]] = {s.id: [] for s in req.target_sentences}
    for seg in raw.get("segments") or []:
        sid = str(seg.get("sentenceId") or "").strip()
        if sid in grouped:
            grouped[sid].append(seg)

    segments: list[dict] = []
    last_idx = len(req.target_sentences) - 1
    for pos, sent in enumerate(req.target_sentences):
        raw_segs = grouped[sent.id]
        if not raw_segs:
            # Safe fallback: never drop any sentence
            segments.append(
                {
                    "segmentId": f"{sent.id}_s0",
                    "sentenceId": sent.id,
                    "sentenceIndex": sent.index,
                    "startOffset": 0,
                    "endOffset": len(sent.text),
                    "speakerId": "char_narrator",
                    "isNewCharacter": False,
                    "cleanText": sent.text,
                    "emotion": "neutral",
                    "intensity": 1,
                    "pauseAfterMs": 650 if pos == last_idx else 220,
                }
            )
            continue

        cursor = 0
        for sub_i, seg in enumerate(raw_segs):
            speaker_id = str(seg.get("speakerId") or "char_narrator").strip() or "char_narrator"
            if speaker_id not in known_ids:
                speaker_id = "char_narrator"

            text_slice = str(seg.get("textSlice") or "").strip()
            if len(raw_segs) == 1 and not text_slice:
                start_off, end_off = 0, len(sent.text)
                clean_text = sent.text
            else:
                start_off, end_off = _locate_slice(sent.text, text_slice, cursor)
                cursor = max(cursor, end_off)
                clean_text = text_slice or sent.text[start_off:end_off] or sent.text

            emotion = str(seg.get("emotion") or "neutral").strip().lower()
            if emotion not in VALID_EMOTIONS:
                emotion = "neutral"

            try:
                intensity = max(1, min(3, int(seg.get("intensity", 1))))
            except (TypeError, ValueError):
                intensity = 1

            try:
                pause_ms = max(0, min(2000, int(seg.get("pauseAfterMs", 240))))
            except (TypeError, ValueError):
                pause_ms = 240

            segments.append(
                {
                    "segmentId": f"{sent.id}_s{sub_i}",
                    "sentenceId": sent.id,
                    "sentenceIndex": sent.index,
                    "startOffset": start_off,
                    "endOffset": end_off,
                    "speakerId": speaker_id,
                    "isNewCharacter": bool(seg.get("isNewCharacter")) or speaker_id in seen_new_ids,
                    "cleanText": clean_text,
                    "emotion": emotion,
                    "intensity": intensity,
                    "pauseAfterMs": pause_ms,
                }
            )

    return {"segments": segments, "newCharacters": new_chars}


def normalize_cast_result(raw: dict, max_characters: int = 8) -> list[dict]:
    """Normalize Gemini cast response into character definitions (excluding narrator)."""
    out: list[dict] = []
    seen_names: set[str] = set()
    for idx, ch in enumerate(raw.get("characters") or []):
        name = str(ch.get("name") or "").strip()
        if not name or name in ("旁白", "Narrator") or name.lower() in seen_names:
            continue
        seen_names.add(name.lower())
        out.append(
            {
                "id": f"char_{len(out) + 1:02d}",
                "name": name,
                "aliases": [str(a).strip() for a in (ch.get("aliases") or []) if str(a).strip()],
                "gender": _clean_gender(ch.get("gender")),
                "ageGroup": _clean_age(ch.get("ageGroup")),
                "personality": str(ch.get("personality") or "").strip()[:80],
            }
        )
        if len(out) >= max_characters:
            break
    return out


def _extract_json_text(payload: dict) -> str:
    candidates = payload.get("candidates") or []
    if not candidates:
        raise ValueError("Gemini returned no candidates")
    parts = (candidates[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        raise ValueError("Gemini returned empty text")
    # Strip markdown fences if model ever wraps JSON
    m = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.S)
    return m.group(1) if m else text


async def call_gemini_json(
    *,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: dict,
    timeout: float = 15.0,
) -> tuple[dict, dict]:
    """Invoke Gemini generateContent with Structured Outputs JSON schema."""
    url = f"{GEMINI_API_BASE}/{model}:generateContent"
    gen_cfg: dict = {
        "temperature": 0.2,
        "responseMimeType": "application/json",
        "responseSchema": response_schema,
    }
    # Disable thinking tokens on Gemini 2.5 Flash/Flash-Lite for sub-second TTFA & minimal cost
    if model.startswith("gemini-2.5"):
        gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}

    body = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": gen_cfg,
    }
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    async with make_llm_client(timeout=timeout) as client:
        res = await client.post(url, json=body, headers=headers)
    if res.status_code != 200:
        detail = res.text[:300]
        logger.error("Gemini HTTP %s: %s", res.status_code, detail)
        raise httpx.HTTPStatusError(
            f"Gemini returned HTTP {res.status_code}",
            request=res.request,
            response=res,
        )
    data = res.json()
    parsed = json.loads(_extract_json_text(data))
    usage = data.get("usageMetadata") or {}
    return parsed, {
        "inputTokens": usage.get("promptTokenCount", 0),
        "outputTokens": usage.get("candidatesTokenCount", 0),
        "cachedTokens": usage.get("cachedContentTokenCount", 0),
    }
