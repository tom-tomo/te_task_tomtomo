Three independent Robot Framework projects, one per task. Each has its own virtual
environment, dependencies, runner script and README.

| Task | Project | System under test | Tests | Test case ids |
|------|---------|-------------------|-------|---------------|
| 1. API | [`api-automation/`](api-automation/README.md) | ReqRes `/api/users` | 12 | `TC-API-001` .. `TC-API-012` |
| 2. Web | [`web-automation/`](web-automation/README.md) | https://www.saucedemo.com | 20 | `TC-WEB-001` .. `TC-WEB-020` |
| 3. Mobile | [`android-automation/`](android-automation/README.md) | Sauce Labs Sample App 2.5.0 (Android) | 20 | `TC-MOB-001` .. `TC-MOB-020` |

## Stack

| Purpose | Tool | Version |
|---------|------|---------|
| Test framework | Robot Framework | 7.4.2 |
| API | RequestsLibrary + JSON Schema validation | 0.9.7 |
| Web | SeleniumLibrary (Selenium 4, drivers resolved by Selenium Manager) | 6.8.0 |
| Mobile | AppiumLibrary + Appium server with the UiAutomator2 driver | 3.2.0 |
| Parallel execution | Pabot | 5.2.2 |
| Reporting | Robot `report.html` / `log.html` + robotframework-metrics dashboard | 3.7.0 |

Python 3.10 or newer is required.

## Quick start (same for every project)

```bash
cd <project>
./setup.sh          # creates .venv and installs requirements.txt
./run.sh all        # runs the suite, results land in results/<timestamp>/
```

Windows: create the environment with `python -m venv .venv`, activate it with
`.venv\Scripts\activate`, run `pip install -r requirements.txt`, then use the `robot` / `pabot`
commands listed in each project README (or run the `.sh` scripts from Git Bash).

## Reports

Every run writes to `results/<timestamp>/`:
- `report.html` - pass/fail summary with statistics by tag and suite (open this first)
- `log.html` - step-by-step detail with screenshots of failures
- `metrics-*.html` - dashboard with charts (suite, test and keyword statistics)
- `output.xml` - machine-readable result for CI
