"""Tests never call a running backend, whatever the local .env points to."""

import os

import dotenv

# config.py loads .env with override=True, which would replace the value below
dotenv.load_dotenv = lambda *args, **kwargs: False
os.environ["FASTAPI_BACKEND_URL"] = "http://127.0.0.1:1"
