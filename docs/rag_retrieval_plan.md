# RAG Retrieval Improvement: Implementation Plan

> Status: **steps 1, 2, 4, 7.1 and 8 done (not committed). Steps 5 to 7 rejected.** Step 3 (recovering the failed
> meetings) is postponed. Branch: `account-link`. Last updated: 2026-12-15.

## Eval result and decision (2026-12-15)

107 questions, all run. The questions are not human-reviewed and cover the 14 searchable meetings.

| Score | Result |
|---|---|
| Route | 100% of 71 |
| Expected meeting found | 100% of 62 |
| Expected turns retrieved | 99.2% of 62 |
| Citations | 100% of 62 |
| Answer contains the expected facts | 97.8% of 89 |
| Refusals | 100% of 12 |
| Expected tools | 100% of 6 |

**Fusion (step 5), reranker (step 6) and summary boost (step 7) are not added.** With the agent choosing the
meeting, only one question missed expected turns, so there is nothing measurable for them to gain. Measured
offline on raw questions, fusion and the small reranker added one to two questions, the reranker cost about
0.8 seconds per search, and the summary boost made results worse (79.0% to 83.9% against 87.1%).

Look again when the library is much larger, or when reviewed questions show retrieval misses.

## 1. Goal

Send the model only the most relevant turns, take them from the right meeting when that is known,
and never answer as if the data were complete when it is not.

## 2. Measured starting point

62 eval questions that have expected turns, searched with the raw question text. The questions are not
human-reviewed, and most have one expected turn.

| Measure | Value |
|---|---|
| Expected turns retrieved, whole library, current code (30 turns) | 75.0% |
| Same, top 8 by the current score | 88.7% |
| Expected turns retrieved, inside the right meeting (current, and top 8) | 94.4% |
| Questions where keyword search matched no turn | 59 of 62 |

| Meetings (69) | Count | Note |
|---|---|---|
| Searchable | 14 | `PROCESSED` with turns |
| Empty | 27 | `PROCESSED`, no turns. All checked 2026-12-14: Fireflies has no sentences and no summary for them. Nothing to recover |
| Failed at embedding | 24 | Checked 2026-12-14: all have text in Fireflies (about 123,000 words, 2.8 times what is stored now) |
| Failed, no transcript | 1 | |
| Deleted by the user | 3 | |

A **searchable meeting** means a `PROCESSED` meeting with at least one turn. A **real summary** means a stored
summary that is not empty and not the placeholder "No transcript content available for this meeting."

## 3. Rules for every step

- Each step works on its own. Work can stop after any step and the system is consistent.
- A step is finished when its tests pass and its check is met. A step that fails its check is not kept.
- **No new database columns or tables.**
- **Change only what is necessary.** A wider change is fine only when it leaves the code clearer. No unrelated
  cleanups or renames. Replaced code is deleted, not left beside the new code.
- A step that fails its check is removed completely, including its settings and dependencies.
- Tests use fake models and make no Gemini calls. Anything that uses Gemini quota or the Fireflies key is
  **asked for first**.
- **A throwaway test database.** `TEST_DATABASE_URL` is not set in the shell or the engine's `.env`, so the
  database tests (scope and account isolation) are skipped silently. Set it up first, never pointing at real
  data. A step with skipped database tests is not finished.
- **Before the first step: auto-sync off, and do not press Sync.** A Fireflies sync that lists a failed meeting
  queues it again, which uses quota. This lasts until step 3, where the failed meetings are recovered.

### How retrieval steps are measured

The question embeddings for the 62 questions are saved once, **before step 2** (one batched embedding request,
asked for first). Every later comparison reads the saved vectors and uses no Gemini quota. Each comparison
reports expected turns retrieved, library-wide and inside the right meeting.

Step 3 adds meetings and so changes the numbers. The score of the last kept retrieval step is measured again
after it, and steps 5 to 7 compare against that new score.

## 4. Steps

| # | Step | Check before moving on |
|---|---|---|
| 1 | Missing-meetings warning and embedding retry | Tests |
| 2 | Top 8 by the current score | At least 88.7% library-wide and 94.4% in the right meeting |
| 3 | Recover the failed meetings | They are searchable |
| 4 | Summary tool and date scoping | Tests |
| 5 | Keyword OR and rank fusion | Keep only if it beats the step 2 score |
| 6 | Reranker | Keep only if it beats the best score so far |
| 7 | Summary boost and its index | Keep only if library-wide score rises |
| 8 | One eval run | Asked for first, in batches using `--ids` |

"Beats" means more expected turns retrieved library-wide, with no fall inside the right meeting.

**Steps 1 to 4 and 8 are the core.** Steps 5 to 7 are optional experiments: each adds code (step 6 a model
dependency, step 7 a migration) for a gain that is not yet shown. Decide on them after step 4.

## 5. Step 1: warning and embedding retry

### 5.1 Missing-meetings warning

Today the "N of M meetings in scope have no transcript" note is added unevenly: `search_transcripts` adds it,
`list_records` only when filtering by person, and `get_stats` skips it for plain meeting counts. It becomes
**one** note built the same way for every tool:

> Note: of the meetings in scope, 27 have no transcript. A further 25 could not be processed and 0 are still
> processing. None of these are covered.

- `FAILED` and queued meetings are counted within the account and the selected project. They are left out when
  a meeting is selected, and are not filtered by date, because they may have none.
- They are also left out when a call is narrowed to chosen meetings or dates and finds some (added after the
  eval: 66 of 99 tool-using answers mentioned missing meetings). If the dates find none, they stay.
- A part with a zero count is omitted. With nothing missing, there is no note.
- The agent prompt says to pass it on when it could change the answer.

### 5.2 Embedding failures

- Retry without the `dimensions` setting only on a "bad request" error, not on every error.
- Leave rate-limit waiting to the OpenAI client, which already backs off.
- Log the provider's status code and message.
- On a rate limit the engine reports `embedding_rate_limited` (still HTTP 502). For that code the backend does
  **not** rerun the whole pipeline straight away. It records the meeting as `embedding_failed`, which follows
  the hourly retry.

**Files:** `engine/graphs/chat_tools.py`, `engine/prompts.py`, `engine/services/embedding_service.py`,
`engine/api/routes.py`, `FS-backend/app/services/engine_client.py`, tests.

## 6. Step 2: top 8 by the current score

- Sort **all** candidates by the current score and keep the best `RETRIEVAL_TOP_K = 8`. This removes the
  speaker and meeting balancing and fixes the rescoring sort bug. No score cut-off (it did worse in testing).
- Candidate queries, weights and the person filter are unchanged.
- Filler turns (the existing "ok / yes / thanks" rule) are dropped instead of penalised. The broader filler
  penalty in `chat_citations.py` stays: it also catches turns the retrieval rule lets through.
- `similarity_score` always holds **the score that ordered the turns**, higher is better. Citations use it to
  pick each meeting's best turn. Steps 5 and 6 keep this rule.
- Show the chosen turns to the model ordered by meeting, then time.
- 8 is per search. The agent can search up to 4 times, so one answer can see up to 32 turns.
- A limit of 4 turns per meeting was measured and gave the same score (88.7% and 94.4%), so it was **not** added.

**Result (2026-12-14):** 88.7% library-wide and 94.4% in the right meeting, 8 turns. Before: 75.0% and 94.4%.
The question embeddings are saved in `FS-AI-Engine/backups/eval_question_embeddings.json` (not in git).

**Files:** `engine/graphs/chat_retrieval.py`, `engine/core/config.py`, `.env.example`, tests.

## 7. Step 3: recover the failed meetings

### 7.1 Batched topic headings (built before re-ingesting)

Ingestion made one chat call per topic segment, so calls grew with every long meeting.

- One call writes the headings for up to 25 segments, with 400 characters of each as the excerpt.
- The reply is structured JSON keyed by segment number. A missing or unusable heading, and every heading of a
  failed call, is built from the segment's text. Ingestion never fails because of headings.
- Chat calls still grow with meeting size, about 25 times more slowly. Embeddings are unchanged.

**Files:** `engine/services/segmenter.py`, `engine/prompts.py`, `tests/test_topic_headings.py`.

### 7.2 Re-ingesting

**Trial (2026-12-15):** one meeting (1,244 words) was recovered in 8 seconds: 98 turns, all embedded, and 17
topics with headings written by Gemini. 23 meetings remain. At this rate they would give about 9,600 turns, so
the estimate below may be up to two times too low.

A batch of five followed. The first meeting was recovered (39 turns); the second hit the embedding rate limit,
so the batch stopped. 22 meetings remain.

- First check the 24 in Fireflies for sentences (Fireflies key, no Gemini). Retry only those that have text.
- Re-ingesting all 24 is estimated at about 5,000 turns, 120 embedding requests and about **40 to 60 chat
  calls** with batched headings (about 700 before). This is scaled from the stored meetings, not counted.
- Retry one by hand and read the logged error. Fix the cause if it is not a passing one, then retry the rest
  in small batches.
- Afterwards auto-sync may be turned on again.
- Measure the step 2 score again.

## 8. Step 4: summary tool and date scoping

### 8.1 Scope: which meetings

Every query is limited to the account, to `PROCESSED` meetings, and to the project selected in the app.
Within that, the **first** rule that applies wins. All three remove other meetings.

| # | Condition | Search |
|---|---|---|
| 1 | A meeting is selected in the app | That meeting |
| 2 | The agent passed meeting ids | Those meetings |
| 3 | The agent passed `date_from` or `date_to` (new on `search_transcripts`) | Meetings in that range |

If none applies, all meetings are searched. A rule that matched titles written in the question was built and
removed: it triggered on none of the 62 eval questions and could narrow a broad question without saying so.

**An empty scope means no results.** If a rule yields no meetings, the search returns "nothing found" at once.
It must never pass an empty id list to retrieval, which treats an empty list as "no limit".

### 8.2 Meeting summaries

New tool `get_meeting_summary(meetings)`: up to 5 meeting ids from `list_records`, returning title, date and
the real summary (cut at 4,000 characters each), or "no summary recorded".

- The same account, project and selected-meeting limits apply. It adds the step 1 note.
- Only `PROCESSED` meetings are read (on failed ones the summary column holds the failure reason).
- Summary answers have **no citation chips**, because a summary has no speaker or timestamp. The answer
  names the meeting and date instead.

**Files:** `engine/graphs/chat_tools.py`, `chat_retrieval.py` (the `PROCESSED` limit), `engine/prompts.py`, tests
(including account isolation for the new tool).

## 9. Step 5: keyword OR and rank fusion

**Key terms:** the words of the search question that are longer than 2 characters or contain a digit, minus
`MEETING_STOP_WORDS`, joined with `or`. If none remain, the keyword list is skipped.

- Two lists within the scope: the 50 nearest by vector and the 50 best by keyword. This replaces the current
  limit of 1,000 and the weighted score.
- `score = sum over the lists containing the turn of 1 / (60 + position)`, positions starting at 1.
  Ties: better vector position first, then turn id.
- Person filter: unchanged, including widening to everyone when nothing is found and the `[NOT said by X]` label.
- With pgvector below 0.8.0 no keyword query runs today. It is added there too, merged with the unindexed
  vector query limited to 50.
- The final 8 apply to the fused order.
- The citation filler penalty (2.0) assumes the weighted score's scale. Fused scores are far smaller, so it
  must be rescaled here, or a filler turn would always rank last.

**Files:** `engine/graphs/chat_retrieval.py`, `chat_retrieval_sql.py`, tests.

## 10. Step 6: reranker

- A local cross-encoder (`fastembed`) scores the question against `meeting title | speaker: text` for the best
  30 turns of the ranking kept so far, and the final 8 come from that order. It uses no Gemini quota.
- Model setting `RERANKER_MODEL`. Start with `Xenova/ms-marco-MiniLM-L-6-v2` (small), and compare
  `BAAI/bge-reranker-base` (about 1 GB). Keep whichever scores higher at acceptable speed on this Mac.
  Its speed here is unknown until measured.
- It runs off the event loop, one call at a time per process, and the model is loaded at startup.
- `RERANKER_ENABLED=false`, a load error or a scoring error: use the previous ranking. An error is logged.
- `conftest.py` sets `RERANKER_ENABLED=false` and reranker tests use a fake model, so no test downloads one.

**Files:** new `engine/services/reranker.py`, `engine/main.py`, `chat_retrieval.py`, `engine/core/config.py`,
`.env.example`, `pyproject.toml`, `uv.lock`, `requirements.txt`, `Dockerfile` (download the model at build),
`conftest.py`, tests.

## 11. Step 7: summary boost

Only when no scope rule of step 4 applies: up to 5 searchable meetings whose title or real summary matches the
key terms of section 9 get a **boost**. Nothing is removed, so a wrong match cannot hide the right turn.

- If fusion was kept: add two more lists, the 20 best by vector and 20 by keyword inside the matched meetings.
- If fusion was not kept: add a fixed bonus to the score of their turns. Its size is chosen by measurement.
- Matching is full-text search and uses no Gemini calls.
- A GIN **expression index** on `meetings` indexes the title and summary text directly, with no new column. The
  query must use exactly the same expression. One Alembic migration adds only the index, following revision
  `b3d7f1a26e58`.

**Files:** `engine/graphs/chat_tools.py`, `chat_retrieval.py`, `FS-backend/app/core/database.py`, one migration,
tests.

## 12. Done when

- The retrieval score is at least 88.7% library-wide and 94.4% in the right meeting on the original data.
- A meeting selected in the app never yields turns from another meeting.
- No search returns more than 8 turns.
- No tool returns another account's data.
- With the reranker off or broken, chat still answers.

## 13. Later stage: decisions, action items and blockers

Starts only after step 8. It replaces the regex tagging with LLM tagging, **stored on the existing turns**.

### 13.1 Storage (`speaker_turns`)

| Tag | Where |
|---|---|
| Question, commitment, blocker | Existing columns `is_question`, `is_commitment`, `is_blocker`, and `metadata.signals` |
| Decision | `decision` in `metadata.signals` |
| Action item | `metadata.action` (one short sentence) and `metadata.owner` (a name, or empty if not stated) |
| Tagging done | `metadata.tags_version`, on every turn that was processed |

The owner is not assumed to be the speaker. Without `tags_version`, "not tagged yet" would look the same as
"nothing found".

### 13.2 At ingestion

- The LLM tagger replaces `SignalTagger` and runs before topic segmentation, which reads `is_question`.
- Turns are sent in windows of bounded size that overlap, so a long meeting is never sent in one call. Each
  turn is tagged by exactly one window; the overlap is context only.
- Output is structured JSON keyed by turn id. Ids that are not in the window are ignored.
- A decision or action item agreed over several turns is tagged on **one** turn, the one that settles it.
- If a window fails, the meeting is still ingested. Those turns get no tags and no `tags_version`.

### 13.3 In chat

- New tool `list_tagged(tag, meetings?, person?, date_from?, date_to?)`, where `tag` is `decision`, `action` or
  `blocker`. `person` means the owner for actions and the speaker otherwise.
- **It reads only turns that have `tags_version`.** Until the backfill has run, the columns still hold regex
  results, which must not be mixed in.
- The database filters. It returns at most 100 rows plus the total count, so a cut list is visible.
- Each row links to its turn, so answers have citations.
- The result says how many meetings in scope are not tagged.
- The same account, project and selected-meeting limits apply as for the other tools.

### 13.4 Existing meetings

A backfill that only updates tags: no re-embedding and no re-segmenting. The engine never writes to the
database, so the engine gets an endpoint that takes turns and returns their tags, and a backend script reads the
turns, calls it and writes the flags and `metadata`. It can stop and resume, skipping turns that already have
the current `tags_version`. It uses chat quota, so it is asked for first and tried on one meeting.

### 13.5 Files

| Area | Files |
|---|---|
| Tagging | new tagger service in place of `engine/services/signal_tagger.py`, `engine/services/pipeline_service.py`, `engine/prompts.py` |
| Carry `action`, `owner`, `tags_version` | `engine/models/schemas.py`, `FS-backend/app/schemas/engine.py`, `FS-backend/app/services/orchestrator_persistence.py` |
| Backfill | `engine/api/routes.py`, `FS-backend/app/services/engine_client.py`, a new backend script |
| Chat | `engine/graphs/chat_tools.py` |

### 13.6 Done when

A hand check of a few meetings shows acceptable missed and false items, for both decisions and action items.
The threshold is agreed after the first meeting is tagged.

## 14. Not in this plan

Context around short turns, summary embeddings, speaker aliases, per-tenant indexes, embedding model
versioning, non-English support, and the `provenance_verified` field.

Paths starting with `engine/`, and the dependency files, are inside `FS-AI-Engine/`.
