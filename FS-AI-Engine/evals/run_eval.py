"""
Scores the chat pipeline against evals/questions.jsonl (real data and real LLM calls; it never writes to the database).
    cd FS-AI-Engine && PYTHONPATH=. uv run python evals/run_eval.py --user <account id>

Scores, each the share of the questions it applies to:
  route      the message was understood as the right kind (question, smalltalk, off_topic, injection)
  meeting    every expected meeting is among the retrieved excerpts or the citations
  turns      share of the expected turns that were retrieved
  answer     every expected fact appears in the answer ("a|b" means either)
  citations  there is at least one citation and all of them are from expected meetings
  refusal    questions that must not be answered got no citations and said so
  tools      every expected tool was called
A question that could not run (provider error, quota) is listed and left out of the scores.
"answer" is a keyword check, not a judgement of correctness: read the failures.
"""

import argparse
import asyncio
import json
import logging
import re
import sys
from collections import defaultdict
from pathlib import Path

from engine.graphs.chat_graph import run_chat_graph

REFUSAL = re.compile(
    r"(do(es)? not|don't|doesn't|cannot|can't|couldn't|unable to|no (relevant|meetings?|record|mention|information|discussion))",
    re.IGNORECASE,
)
STOP_AFTER_ERRORS = 3  # in a row: the provider is down or the quota is used up


def score(expected: dict, result: dict) -> dict[str, float]:
    answer = result.get("answer") or ""
    cited = {c["meeting_id"] for c in result.get("citations") or []}
    chunks = result.get("retrieved_chunks") or []
    if expected["refuse"]:
        return {"refusal": float(not cited and bool(REFUSAL.search(answer)))}
    scores: dict[str, float] = {}
    if expected["intent"]:
        kind = expected["intent"] if expected["intent"] in ("smalltalk", "off_topic", "injection") else "question"
        scores["route"] = float(result.get("query_intent") == kind)
    wanted = set(expected["meeting_ids"])
    if wanted:
        scores["meeting"] = float(wanted <= cited | {c["meeting_id"] for c in chunks})
    if expected["turn_ids"]:
        got = {c["turn_id"] for c in chunks}
        scores["turns"] = len(got & set(expected["turn_ids"])) / len(expected["turn_ids"])
        scores["citations"] = float(bool(cited) and cited <= wanted)
    if expected.get("tools") and "agent_tools" in result:
        scores["tools"] = float(set(expected["tools"]) <= set(result["agent_tools"]))
    low = answer.lower()
    if expected["facts"]:
        scores["answer"] = float(all(any(a.lower() in low for a in fact.split("|")) for fact in expected["facts"]))
    return scores


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--user", required=True, help="account whose meetings the questions are about")
    parser.add_argument("--file", default=str(Path(__file__).with_name("questions.jsonl")))
    parser.add_argument("--ids", nargs="*", help="run only these question ids")
    parser.add_argument("--limit", type=int, help="run only the first N questions")
    parser.add_argument("--reviewed-only", action="store_true", help="only questions a person has checked")
    parser.add_argument("--sleep", type=float, default=0.0, help="seconds between questions, for rate limits")
    args = parser.parse_args()

    cases = [json.loads(line) for line in Path(args.file).read_text().splitlines() if line.strip()]
    cases = [c for c in cases if (not args.ids or c["id"] in args.ids) and (c["reviewed"] or not args.reviewed_only)]
    cases = cases[: args.limit]
    logging.disable(logging.CRITICAL)

    totals: dict[str, list[float]] = defaultdict(list)
    not_run, errors_in_a_row = [], 0
    for case in cases:
        try:
            result = await run_chat_graph(case["question"], args.user, history=case["history"])
            error = "search could not run" if result.get("routing_mode") == "LANGGRAPH_UNAVAILABLE" else None
        except Exception as exc:  # any failure is reported and the run goes on
            error = f"{type(exc).__name__}: {str(exc)[:120]}"
        if error:
            not_run.append(case["id"])
            errors_in_a_row += 1
            print(f"{case['id']}  NOT RUN  {error}")
            if errors_in_a_row >= STOP_AFTER_ERRORS:
                print("Stopping: several questions in a row could not run.")
                break
            continue
        errors_in_a_row = 0
        scores = score(case["expected"], result)
        for name, value in scores.items():
            totals[name].append(value)
        failed = [name for name, value in scores.items() if value < 1]
        if failed:
            print(f"{case['id']}  {case['category']:<11} failed: {', '.join(failed):<30} {case['question']}")
        await asyncio.sleep(args.sleep)

    scored = len(next(iter(totals.values()), []))
    print(f"\nQuestions: {len(cases)} selected, {len(not_run)} not run")
    for name in ("route", "meeting", "turns", "answer", "citations", "refusal", "tools"):
        if totals[name]:
            print(f"  {name:<10} {100 * sum(totals[name]) / len(totals[name]):5.1f}%  of {len(totals[name])}")
    return 0 if scored or totals else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
