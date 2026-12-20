# Decisions

## Separate app.ts and index.ts in the API
- **Chose:** `app.ts` defines the routes and `index.ts` starts the server.
- **Rejected:** one file that does both.
- **Why:** tests can import the app without opening a port.
