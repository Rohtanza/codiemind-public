# Connect the backend

CodieMind keeps your memories in a local backend (SQLite for the records, ChromaDB for search).
Start it from `codiemind/backend`:

```
uv run uvicorn app.main:app --port 8000
```

The status bar shows **CodieMind · N memories** when it is connected. Change the address in the
setting `codiemind.backendUrl`.
