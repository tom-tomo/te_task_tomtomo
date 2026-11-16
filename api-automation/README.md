## Prerequisites

- Python 3.10+
- A free ReqRes API key. ReqRes now rejects requests that do not send an `x-api-key` header;
  create a key at https://app.reqres.in.

## Setup

```bash
./setup.sh                 # creates .venv, installs requirements.txt, creates .env
# edit .env and set REQRES_API_KEY=<your key>
```

The key is read from `.env` or the `REQRES_API_KEY` environment variable - it is never stored in the code.
Note that request headers are written to `log.html`, so treat that file as sensitive if you share it.

## Run

| Goal | Command |
|------|---------|
| Everything | `./run.sh all` |
| One test case | `./run.sh test TC-API-005` |
| One suite | `./run.sh suite create_user` |
| By tag | `./run.sh tag smoke` (also `regression`, `positive`, `negative`, `contract`) |
| Suites in parallel | `./run.sh parallel 4` |

Without the script: `robot --outputdir results --include TC-API-005 tests`

## Structure

```
api-automation/
|-- config/environment.py            base URL, API key, timeouts (env / .env driven)
|-- resources/
|   |-- common/api_client.resource   session, generic request sender, shared assertions
|   |-- endpoints/users_api.resource one keyword per endpoint (service object)
|   |-- data/users_data.py           payloads and fixture ids
|   |-- schemas/*.json               JSON Schema contracts for each response
|   `-- libraries/JsonSchemaLibrary.py
|-- tests/users/                     one suite per endpoint
|-- run.sh / setup.sh / requirements.txt
`-- results/<timestamp>/             report.html, log.html, metrics dashboard
```

## Coverage

| Id | Endpoint | Scenario |
|----|----------|----------|
| TC-API-001 | GET /users | Returns a paginated collection (status, contract, response time) |
| TC-API-002 | GET /users | Honours the `page` parameter |
| TC-API-003 | GET /users | Page beyond the last one returns an empty collection |
| TC-API-004 | GET /users | Rejected without an API key |
| TC-API-005 | POST /users | Creates a user with a valid payload |
| TC-API-006 | POST /users | Generates a unique id per request |
| TC-API-007 | GET /users/{id} | Returns the detail of an existing user |
| TC-API-008 | GET /users/{id} | Unknown id returns 404 |
| TC-API-009 | GET /users/{id} | Detail is consistent with the list entry |
| TC-API-010 | PUT /users/2 | Updates a user with a full payload |
| TC-API-011 | PUT /users/2 | Updates a user with a partial payload |
| TC-API-012 | DELETE /users/{id} | Deletes a user (204, empty body) |
