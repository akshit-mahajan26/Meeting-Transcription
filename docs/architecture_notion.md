# Meeting Transcript Platform: Architecture

## Table of Contents

0. Currently deployed system
1. What Is the Meeting Transcript Platform
2. Why It Is Required
3. Business Layer
4. Conceptual Layer
5. Physical Layer
6. Progress
7. Feedbacks

## 0. Currently deployed system

https://talkstack-io.streamlit.app/

## 1. What is the Meeting Transcript Platform

The platform turns recorded meetings into a searchable knowledge base that anyone on the team can question in plain English. A user links their Fireflies account once (or pastes a single transcript link); the system fetches, structures and stores every meeting. The user then asks questions in a chat and receives a short answer with citations pointing to the exact speaker and moment in the meeting.

In one sentence: the platform makes every recorded meeting queryable, with answers that are grounded in what was actually said and traceable to the source.

## 2. Why It Is Required

### 2.1 The Problem

| Challenge | Without the Platform | With the Platform |
| --- | --- | --- |
| Getting meetings in | Export or copy each transcript by hand | Link the Fireflies account once; new meetings arrive on their own |
| Finding a decision or commitment | Open recordings or long transcripts and search manually | Ask one question and get the answer with its source |
| Identifying meeting attendance | Check calendars and notes manually to determine who attended which meetings | Retrieve attendance information directly from the database |
| Answering questions across multiple meetings | Reread individual meetings and compare information manually | Ask one question and retrieve evidence across multiple meetings |
| Trusting AI-generated answers | No easy way to verify where an answer came from | Every answer cites the speaker, timestamp, and a quote snippet |
| Sharing one tool across team members | Risk of unauthorized access to other members' meetings | Strict per-account data isolation |

## 3. Business Layer

### 3.1 Who Uses It

There is a single role: a signed-in team member. Each account brings in its own meetings and asks questions about them. Two accounts never see each other's data, even if they use the same project name.

### 3.2 The Input and the Output

**Input - two ways :**

- **Link a Fireflies account:** the user pastes their Fireflies API key and confirms with their platform password. Every meeting the key can see is brought in on **Sync now** or automatically every 10 minutes (**Auto-sync**).
- **Paste a link** (needs a linked Fireflies account): a Fireflies dashboard link on the Ingest page, optionally with a project name and title.

Either way the system reads these fields from Fireflies:

| Field | Description |
| --- | --- |
| `sentences` | One record per utterance, containing the speaker, text, start time, and end time |
| `title`, `date`, `duration` | Meeting metadata, including the meeting title, date, and duration |
| `summary` | Fireflies.ai's meeting overview, preferred when available in storage |

Example :

> 📷 *screenshot: Fireflies transcript link on the Ingest page*

Direct audio or video links are accepted and forwarded to Fireflies for transcription, but the resulting transcript is not yet pulled back automatically.

**Output - a cited answer :** Chat reply contains:

| Output | Description |
| --- | --- |
| Answer | Short, conversational response grounded in the retrieved context, streamed as it is written |
| Citations | Speaker, time range, and a 280-character snippet per turn; one entry per meeting for cross-meeting searches |
| Reasoning | Explains how the question was interpreted, including the project, speaker, meeting, and date |

Example :

> 📷 *screenshot: answer with citation cards*

### 3.3 The Failure Handling Loop

The platform prefers an honest "I could not find that" over a made-up answer. Each step has a defined behaviour when it cannot proceed.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16}}}%%
flowchart TD
A([User question]) --> B{Rewrite and analysis calls OK?}
B -- No --> B2[Use the original question, full retrieval]
B -- Yes --> S{Greeting or thanks?}
S -- Yes --> X0([Short friendly reply - no search, no citations])
S -- No --> C
B2 --> C{Meeting held on the requested date?}
C -- No --> X1([Message: no meetings recorded for that date])
C -- Yes --> D{Pure inventory question?}
D -- Yes --> L[Answer from database records only]
D -- No --> E{Relevant turns found?}
E -- No --> X2([Message: nothing relevant found - no LLM call])
E -- Yes --> L2[Write grounded answer]
L --> G[Cite only the sources used]
L2 --> G
G --> H([Answer + citations])
```

If the AI model fails while an answer is being written, the user sees an error; no substitute answer is made up.

At ingestion, an unsupported link returns 400, pasting a link without a linked Fireflies account returns 409, a meeting ID owned by another account returns 409, the engine call is retried 3 times with backoff, and the database write is one transaction so a failure leaves no half-loaded meeting. If ingestion still fails, the meeting is saved as **Failed** with one of 16 precise causes: temporary ones (Fireflies or engine unreachable, rate limit, embeddings failed) are retried automatically (by default every hour for 7 days); permanent ones (no transcript, not found, key rejected) are shown as **Needs attention**. The Meetings page's **Failed** view lists each one with its reason and offers **Retry** and **Delete**.

### 3.4 What Has Been Achieved

| Capability | What It Gives the User |
| --- | --- |
| Account Sign-up, Login, and Isolation | A private knowledge base for each user; logins survive a page refresh |
| Fireflies Account Linking | Every meeting brought in with Sync now or automatic sync every 10 minutes |
| Link-Based Ingestion | Meetings become searchable shortly after the transcript link is submitted |
| Failure Reasons, Retry, Delete | Every failed meeting shows why, retries itself when the cause is temporary, and can be retried or deleted |
| Inventory Answers | Exact counts and lists of projects, meetings, and participants |
| Participant Questions | Answers questions such as "Which meetings did X attend?" |
| Content Questions | Retrieves facts, decisions, commitments, rationale, and summaries |
| Meeting and Date Awareness | Understands references such as "last meeting," "June 12," or a specific meeting ID or title |
| Cross-Meeting Questions | Combines evidence from all relevant meetings rather than relying only on the best-matching result |
| Source Citations | Shows the source supporting each answer |
| Refusing to Guess | Acknowledges when the available records do not contain the answer |

## 4. Conceptual Layer

### 4.1 Two Pipelines, One Shared Store

The platform is two decoupled pipelines sharing one database. The **Ingestion Pipeline** runs once per meeting and turns a transcript into structured, embedded data.
The **Query Pipeline** runs on every question: it understands the question, retrieves evidence from the stored data, and writes a cited answer. The query pipeline never changes stored data.

```mermaid
flowchart LR
    T([Fireflies transcript]) --> ING["Ingestion Pipeline<br/>runs once per meeting"]
    ING --> DB[("Shared store<br/>PostgreSQL + pgvector<br/>projects, meetings, topics, speaker turns")]
    Q([User question]) --> QP["Query Pipeline<br/>runs on every question"]
    DB --> QP
    QP --> A([Cited answer])
```

| Tier | Table | Holds |
| --- | --- | --- |
| Owner | `users` | Email, bcrypt password hash, encrypted Fireflies key and sync settings; every downstream table includes a `user_id` referencing this table |
| 1 | `projects` | Project grouping, scoped per account |
| 2 | `meetings` | Meeting title, date, summary, content hash, source (link, sync or kept), status, failure cause and queue fields |
| 3 | `meeting_topics` | Topic headings of 5–6 words |
| 4 | `speaker_turns` | Speaker, text, timestamps, signal flags, 1536-dimensional embeddings, and a full-text column |

**Meeting lifecycle :** every meeting, however it arrived, moves through the same states:

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16}}}%%
flowchart LR
    Q["Queued"] --> P["Processing"]
    P --> OK["Processed<br/>searchable"]
    P --> F["Failed"]
    F -- "temporary cause" --> R["Retrying<br/>default: hourly, 7 days"]
    R --> Q
    F -- "permanent cause, or retries used up" --> N["Needs attention"]
    N -- "user presses Retry" --> Q
    OK -- "user deletes" --> D["Deleted"]
    N -- "user deletes" --> D
    D -- "synced meeting, Bring back deleted + Sync now" --> Q
```

A deleted link meeting is removed completely. A deleted synced meeting leaves a hidden marker, so later syncs do not add it again until the user asks for it back.

### 4.2 Pipeline 1: Ingestion

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16}}}%%
flowchart TD
    A["User pastes a link<br/>POST /meetings/ingest-link"] --> V{"Link valid, Fireflies<br/>linked and meeting not<br/>owned by another account?"}
    V -- "No" --> X1["400 / 409"]
    V -- "Yes" --> QU
    S["Fireflies sync<br/>Sync now or every 10 min"] --> L["List the account's meetings<br/>page by page"]
    L --> NEW{"New or changed?"}
    NEW -- "No" --> SKIP["Unchanged - nothing queued"]
    NEW -- "Yes" --> QU[("Queue<br/>meetings.ingest_requested_at")]
    QU --> RUN["Ingest runner claims it<br/>max 3 at once, default 20 min limit"]
    RUN --> F["Fetch transcript from Fireflies<br/>with the user's key"]
    F --> H{"Same content hash<br/>and already processed?"}
    H -- "Yes" --> I["Skip - idempotent"]
    H -- "No" --> E["AI engine /transcript/process-full<br/>3 attempts, backoff 1s / 2s / 4s"]
    E --> DB["One DB transaction:<br/>project, meeting, topics, turns"]
    DB --> OK["Processed - searchable"]
    F -- "error" --> FAIL["Failed with a precise cause"]
    E -- "error" --> FAIL
```

1. **Intake:** a pasted link returns **HTTP 202** immediately; a sync lists the account's meetings and queues only new or changed ones. Both mark the meeting as requested in a queue kept in the `meetings` table.

2. **Claim:** a runner inside the backend claims up to 3 queued meetings with `FOR UPDATE SKIP LOCKED`, so two backend replicas never process the same meeting.

3. **Fetch and idempotency:** the transcript is pulled from Fireflies and a SHA-256 hash of its `speaker:text` lines is compared with the stored one. Unchanged means skip; changed means rebuild in place.

4. **Process in the AI engine** (3 attempts, 1 s / 2 s / 4 s backoff):

| Step | What It Does |
| --- | --- |
| Normalize | Merges consecutive sentences from the same speaker into turns, each with a deterministic ID |
| Tag Signals | Uses regex-based rules to flag questions, commitments, and blockers |
| Embed (Parallel) | Generates 1536-dimensional Gemini embeddings from `[time] Speaker: text`, processed in batches of 50 |
| Segment (Parallel) | Groups turns into topics using word-overlap similarity between neighbouring windows of 2–10 turns; an LLM generates a 5–6-word heading for each topic |
| Summarize | Overview, decisions, commitments, blockers, each tied to its source turn. Items are extracted by rules from the turns, so no turn ID can be invented; the LLM only writes the short overview, and only when Fireflies supplied no summary |

5. **Persist atomically:** one transaction claims the project, upserts the meeting, inserts topics, and bulk-inserts turns (each attached to a topic by time window). Any failure rolls everything back and the meeting is marked Failed with its cause.

**Fireflies account sync :**
- **Linking:** connecting checks the key with Fireflies, stores it encrypted, and starts a first sync at once.
- **Full and incremental syncs:** the first sync, and one at least every 7 days, lists every meeting; the others list only meetings since the last sync, with 24 hours of overlap.
- **Meetings removed from Fireflies:** a full sync schedules them for deletion after the retention period (`MEETING_RETENTION_DAYS`, default 7). A deletion date is only honoured once the account is disconnected, or has completed a full sync since it was connected, so a reconnect that has not finished syncing never deletes meetings still in Fireflies.
- **Meetings owned by another account:** skipped and listed by title.
- **Disconnecting:** removes the key at once and schedules synced meetings for deletion after the same retention period; reconnecting the same account within that window keeps them. Before or after disconnecting, a synced meeting can be kept: the **Keep this meeting** button (Meetings page, Manage menu), the **Keep these meetings** button on the deletion warning, or **Keep my synced meetings** in the disconnect dialog. Kept meetings carry their own **Kept** tag, are no longer synced, and are never deleted by a disconnect or purge. Link meetings are permanent as before.

**Scheduled jobs :** a scheduler inside the backend wakes every 60 seconds; with several backend replicas, only one (elected with a database lock) runs the jobs:

| Job | What It Does |
| --- | --- |
| Auto-sync | Syncs each account with Auto-sync on whose last sync is older than 10 minutes |
| Retries | Re-queues temporary failures whose last attempt is older than `FAILED_RETRY_INTERVAL_MINUTES` (default 60), within their retry window (`FAILED_RETRY_WINDOW_DAYS`, default 7) |
| Key re-encryption | Re-encrypts stored Fireflies keys after the encryption key is rotated (hourly) |
| Purge | Deletes meetings whose deletion date has passed (hourly) |

### 4.3 Pipeline 2: Query Processing

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16}}}%%
flowchart TD
    START(["POST /api/v1/query or /query/stream"]) --> EF["extract_filters<br/>rewrite query, load account records,<br/>analyse query: intent / project / speaker / meeting / date"]
    EF -- "greeting or pleasantry" --> SM["smalltalk<br/>short reply, no search, no citations"]
    EF -- "no meeting held on requested date" --> FB["fallback<br/>'No meetings are recorded for DATE'"]
    EF -- "pure inventory question<br/>skip_retrieval = true" --> LS
    EF -- "everything else" --> EQ["embed_query<br/>1536-d vector of the cleaned question"]
    EQ --> VR["vector_retrieval<br/>HNSW vector + full-text candidates,<br/>keyword + speaker scoring, diverse selection"]
    VR -- "chunks or relevant meetings found" --> LS["llm_synthesis<br/>grounded prompt, temp 0.2, SOURCES line"]
    VR -- "nothing found" --> FB2["fallback<br/>'no relevant excerpts found'"]
    LS --> FC["format_citations<br/>cite only the excerpts the model used"]
    FC --> END1(["answer + citations + routing_mode"])
    FB --> END2(["answer, no citations"])
    FB2 --> END2
    SM --> END2
```

A **LangGraph** state graph with four exits: normal retrieval, a database-only shortcut for pure inventory questions, a small-talk reply for greetings, and a fallback that never calls the answer LLM.

**Layer 1, Understand the question :**
Two small LLM calls, each with its own prompt and no regex or keyword rules in code:
1. Rewrite (`chat_rewrite.py`) only fixes typos and makes follow-ups standalone, using the user's earlier messages (never the assistant's answers). Greetings are returned unchanged.
2. Analysis (`chat_analysis.py`) holds every routing rule in one system prompt and returns: `intent`, `speaker`, `meeting_id`, `project_id`, `cross_meeting` (search all meetings, no single-meeting lock), `time_scope` (`latest` or `earliest`), date range, `catalog_entities` (which listings are needed) and `needs_retrieval`. It sees the account's participants, projects and 50 most recent meetings (id, title, date, oldest to newest), so titles and ordinal references ("the second call") resolve there. Every returned name or ID is validated against the account's records and dropped if unknown. If the call fails, the default is a content question with full retrieval.

Meeting scope is applied in this order: UI selection, the model's `meeting_id`, date, then `time_scope` (newest or oldest meeting, also per participant). The intent is one of:
- Small talk: greetings, thanks, "what can you do". The analysis writes a short reply; the graph skips retrieval and citations.
- Catalog: counts and lists of projects, meetings, participants.
- Participant involvement: which meetings a person attended.
- Content Q&A: everything else, answered by retrieval.

**Layer 2, Retrieve :**
The question is embedded. Candidates come from two index-backed queries on this account's turns, merged by turn: the nearest turns by vector similarity (HNSW index with iterative scans, so meeting, date, project and speaker filters do not cut the result short) and full-text matches on the question's keywords (GIN index). Each candidate is scored: 3 x vector similarity, + 1.5 per query keyword found, + 3.5 if the speaker is the person named, - 2 for filler such as "ok". Across several meetings, selection forces diversity so one meeting cannot dominate. If a speaker filter returns nothing, the search repeats without it.

**Layer 3, Synthesize :**
The prompt holds numbered excerpts (meeting, held-on date, speaker, time, quote), database records with counts already computed in code, the recent chat history (always included, last 5 question and answer pairs) and today's date. For inventory questions, inferred scope or no scope, the records list every available meeting in date order, so "first" and "last" are grounded in the full timeline, an explicit single-meeting question gets only that meeting. Inventory questions are never treated as locked to the selected meeting. Rules: 2 to 5 sentences, use only the supplied context and say so when information is missing, never show internal IDs, and end with a `SOURCES` line. The answer streams to the browser as it is written.

**Layer 4, Cite :**
Because the model reports which part it used, exactly those are cited. Greetings and database-only answers show none. With one meeting in scope the user gets turn-level cards; otherwise one card per meeting.

### 4.4 Safeguards

Independent layers, so if one fails the others still hold: login gate (valid JWT), internal key (the engine accepts only the backend), account scope (every SQL filtered by `user_id`), encrypted Fireflies keys (never sent back to the browser), password re-check for connecting or disconnecting Fireflies and deleting meetings (5 wrong attempts per 15 minutes), a minimum of 8 characters for new passwords, rate limits, grounded prompt, and a source filter that cites only what the answer used.

## 5. Physical Layer

### 5.1 Technology Stack

| Component | Technology | Role |
| --- | --- | --- |
| Frontend | Streamlit | Login, overview, chat with citations, meeting browser with failed view, and ingestion (Fireflies linking, add a link, status) |
| Backend API | FastAPI | Authentication, account scoping, Fireflies linking and sync, ingestion queue and runner, scheduled jobs, and query proxy |
| AI Engine | FastAPI + LangGraph | Transcript ingestion and NLP, chat pipeline, and internal-key-only access |
| LLM / Embeddings | Gemini 2.5 Flash / Gemini Embedding 001 (1536 dimensions) | Query rewriting and analysis, answer synthesis, topic heading generation, and vector embeddings |
| Database | PostgreSQL + pgvector (0.8+) | Relational data storage, ingestion queue, HNSW cosine-similarity index, and GIN full-text index |
| Authentication | bcrypt + JWT (HS256) | Password hashing, token generation, and session authentication kept across page refreshes |
| Secrets | Fernet (`cryptography`) | Encryption of stored Fireflies API keys, with key rotation |
| Transcript Source | Fireflies.ai (GraphQL API) | Fetches meeting transcripts and associated metadata with each user's key |
| Deployment | Docker Compose | Database, engine, backend and frontend; only the frontend port is published |
| Evaluation | DeepEval | 50-question benchmark harness |

### 5.2 System Architecture: Overview

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16}}}%%
flowchart TB
    USER(["User (browser)"])
    subgraph FE["Frontend - Streamlit"]
        PAGES["Pages: login, overview,<br/>assistant, meetings, ingest"]
        FAPI["REST client"]
    end
    subgraph BE["Backend - FastAPI"]
        AUTH["Auth, sessions and<br/>account scoping"]
        FFL["Fireflies linking<br/>and sync"]
        ING["Ingest queue<br/>and runner"]
        SCH["Scheduler<br/>auto-sync, retries, purge"]
        QPX["Query proxy"]
        READ["Meeting APIs"]
    end
    subgraph AI["AI Engine - FastAPI"]
        INGEST["Ingestion NLP"]
        CHAT["Chat pipeline<br/>LangGraph"]
    end
    DB[("PostgreSQL<br/>+ pgvector")]
    FF["Fireflies.ai"]
    GEM["Google Gemini"]

    USER --> PAGES
    PAGES --> FAPI
    FAPI -- "JWT" --> AUTH
    FAPI --> FFL
    FAPI --> ING
    FAPI --> QPX
    FAPI --> READ
    FFL -- "list meetings" --> FF
    FFL -- "queue" --> DB
    SCH --> FFL
    SCH --> DB
    ING -- "fetch" --> FF
    ING -- "internal key" --> INGEST
    ING -- "writes" --> DB
    AUTH --- DB
    READ --- DB
    QPX -- "key + user_id" --> CHAT
    INGEST --> GEM
    CHAT --> GEM
    CHAT -- "SQL by user_id" --> DB
```

The frontend only calls the backend. The backend has no AI logic: its query route adds the authenticated `user_id` and a shared internal key and passes the request on. All language processing, embeddings and retrieval live in the AI engine, which can be scaled or replaced independently. Background work (the ingest runner and the scheduler) runs inside the backend process with its state in PostgreSQL, so no extra queue or worker service is needed.

**Isolation :** `user_id` is on every table and in every engine query; the backend takes it from the verified token, never from the request body; project IDs are stored as `user:name`; and automated tests confirm that naming another account's meeting, project or speaker returns nothing.

### 5.3 System Architecture: Query Processing

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant FE as Frontend
    participant BE as Backend
    participant EN as AI Engine (LangGraph)
    participant GM as Gemini
    participant DB as PostgreSQL

    U->>FE: Types a question
    FE->>BE: POST /api/v1/query/stream with last 5 Q and A as history
    BE->>BE: Verify JWT, resolve project scope, set user_id from the token
    BE->>EN: Forward + X-Internal-Api-Key + user_id
    EN->>DB: Account's meetings, projects, speakers
    DB-->>EN: records
    EN->>GM: rewrite_query - fix typos, standalone question
    GM-->>EN: rewritten question
    EN->>GM: analyze_query - routing rules plus known speakers, projects, recent meetings
    GM-->>EN: JSON intent, speaker, meeting_id, project_id, dates, time_scope, catalog_entities, needs_retrieval
    alt greeting or pleasantry
        EN-->>BE: short reply, no citations
    else no meeting on requested date
        EN-->>BE: fallback answer, no citations
    else pure inventory question
        EN->>GM: synthesize from catalog records only
    else content question
        EN->>GM: embed the cleaned question
        GM-->>EN: 1536-d vector
        EN->>DB: HNSW vector search + full-text search on speaker_turns for this user
        DB-->>EN: candidate turns
        EN->>EN: merge, score, diversify, select excerpts
        EN->>GM: grounded prompt with excerpts and records
        GM-->>EN: answer + SOURCES line
        EN->>EN: format citations from used sources
    end
    EN-->>BE: answer tokens, then final answer + citations
    BE-->>FE: streamed events
    FE-->>U: Answer appears as it is written, then citation cards
```

### 5.4 System Architecture: Document Ingestion

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant FE as Frontend
    participant BE as Backend API
    participant RN as Ingest runner (in backend)
    participant FF as Fireflies
    participant EN as AI Engine
    participant GM as Gemini
    participant DB as PostgreSQL

    alt Paste a link
        U->>FE: Paste Fireflies link + project
        FE->>BE: POST /meetings/ingest-link (Bearer JWT)
        BE->>BE: Verify JWT, parse link, check Fireflies is linked and ID not owned by others
        BE->>DB: Mark meeting as queued
        BE-->>FE: 202 queued
    else Fireflies sync (Sync now or auto-sync)
        BE->>FF: List the account's transcripts, page by page
        FF-->>BE: ids, titles, sentences
        BE->>DB: Queue new or changed meetings
    end
    RN->>DB: Claim queued meetings (FOR UPDATE SKIP LOCKED, max 3)
    RN->>FF: GraphQL transcript(id) with the user's key
    FF-->>RN: sentences, title, date, summary
    alt same hash and already PROCESSED
        RN->>RN: Skip - idempotent hit
    else empty transcript
        RN->>DB: FAILED - No transcript (not retried)
    else new or changed
        RN->>EN: POST /transcript/process-full (internal key)
        EN->>EN: Normalize into turns, tag signals
        par embed turns
            EN->>GM: Batch embeddings (50 per call, 4 in parallel)
            GM-->>EN: 1536-d vectors
        and segment topics
            EN->>GM: Title per segment (6 in parallel)
            GM-->>EN: 5-6 word headings
        end
        EN->>EN: Summarize: overview, decisions, commitments, blockers
        EN-->>RN: level1_turns, level2_segments, level3_summary
        RN->>DB: BEGIN - project, meeting, topics, turns - COMMIT
    end
    Note over RN,DB: On any error: meeting saved as FAILED with its cause,<br/>retried (default: hourly for 7 days) if the cause is temporary
```

### 5.5 Sessions and the Interface

**Sessions :** a login lasts 12 hours (`ACCESS_TOKEN_EXPIRE_MINUTES=720`) and is kept in a browser cookie, so refreshing the page does not log the user out. The frontend refreshes the token before it expires, an optional `SESSION_IDLE_TIMEOUT_MINUTES` can log out inactive users, and logging out ends every session of the account on every device. The session limits, ingestion timeout (`INGEST_TIMEOUT_SECONDS`), deletion retention and retry timing are environment settings, so no code change is needed to change them.

**Interface :** the navigation bar appears only after login and holds the page links and the account menu. Each page has one job:

| Page | Purpose |
| --- | --- |
| Login | Log in or sign up |
| Overview | Counts, a "needs attention" banner, a quick question box, recent meetings |
| Assistant | Chat with citations; a sidebar limits answers to one meeting, project or speaker |
| Meetings | **Library**: browse and search meetings, read summaries and transcripts, ask about one, move it to a project, delete it. **Failed**: every failed meeting with its reason and next step, with Retry and Delete |
| Ingest | Connect Fireflies (Sync now, Auto-sync, Bring back deleted, Settings), add a meeting by link, and a read-only status of every meeting |

## 6. Progress

### Example Queries

1. Catalog queries

    > 📷 *screenshot*

2. Time period queries

    > 📷 *screenshot*

3. History follow up queries

    > 📷 *screenshot*

4. Summarization and Refusal queries

    > 📷 *screenshot*

5. Fireflies account linking and sync

    > 📷 *screenshot*

## 7. Feedbacks

Feedback I'd like on:

- Any suggestions on improving the overall architecture.
- Please test the agent and share the feedback, along with any improvements you'd suggest.
