"""
Regression check on real data (staging database + real LLM calls, so it is a script, not a pytest test):
    cd FS-AI-Engine && PYTHONPATH=. uv run python evals/real_questions.py
Each question must be searched in the right meeting and find transcript excerpts.
Add every question that ever fails in the chatbot to CASES.
"""

import asyncio
import logging
import sys

from engine.graphs.chat_graph import run_chat_graph

USER_ID = "2ff8b249-00dc-4b5c-a5ec-df6a75e26106"
LATEST_NOLOCODE = "01M8ZPDJ7SNATZGTHFFP293RMZ"  # Akili x Sfs Standup, 7 Dec 2026 (kept)
FIRST_NOLOCODE = "01KQBRC3M5TCY9WDC7SQVV3X6F"  # Nolocode Meeting, 29 Apr 2026

CASES = [
    ("Who all participated the latest NOLOCODE meeting?", LATEST_NOLOCODE),
    ("who all spoke in the latest NOLOCODE meeting?", LATEST_NOLOCODE),
    ("What was discussed in the latest NOLOCODE meeting?", LATEST_NOLOCODE),
    ("What was discussed in the latest meeting?", LATEST_NOLOCODE),
    ("Summarize the earliest NOLOCODE meeting", FIRST_NOLOCODE),
    ("What were the action items in the last NOLOCODE standup?", LATEST_NOLOCODE),
]


async def main() -> int:
    logging.disable(logging.CRITICAL)
    failures = 0
    for question, meeting_id in CASES:
        result = await run_chat_graph(question, USER_ID)
        found = {c["meeting_id"] for c in result.get("retrieved_chunks") or []}
        ok = found == {meeting_id} and "do not contain" not in result["answer"].lower()
        failures += not ok
        print(f"{'PASS' if ok else 'FAIL'}  {question}  (searched: {sorted(found) or 'nothing'})")
    print(f"\n{len(CASES) - failures}/{len(CASES)} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
