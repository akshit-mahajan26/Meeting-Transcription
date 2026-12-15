"""
Tests never touch what the local .env points to: not its database, engine, Fireflies or tracing.
Database tests run only against TEST_DATABASE_URL, a throwaway Postgres.
"""

import os

import dotenv

_NOWHERE = "127.0.0.1:1"  # nothing listens here: a test that reaches for a real service fails instead

# The settings modules load .env with override=True, which would replace the values below
dotenv.load_dotenv = lambda *args, **kwargs: False
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"postgresql+psycopg://none:none@{_NOWHERE}/none"
os.environ["AI_ENGINE_URL"] = f"http://{_NOWHERE}"
os.environ["FIREFLIES_API_URL"] = f"http://{_NOWHERE}/graphql"
os.environ["LANGSMITH_TRACING"] = "false"
