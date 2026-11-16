# Web Automation - https://www.saucedemo.com

Robot Framework + SeleniumLibrary, written in Gherkin style on top of page objects.

## Prerequisites

- Python 3.10+
- Chrome, Firefox and/or Edge installed. Browser drivers are downloaded automatically by Selenium Manager.

## Setup

```bash
./setup.sh        # creates .web_test_regres_venv, installs requirements.txt, creates .env
```

Optional settings in `.env`: `BROWSER`, `HEADLESS`, `BASE_URL`, `REMOTE_URL` (Selenium Grid), `SAUCE_PASSWORD`.

## Run

| Goal | Command |
|------|---------|
| Everything | `./run.sh all` |
| Single test case | `./run.sh test TC-WEB-016` |
| Single test suite | `./run.sh suite checkout` (`login`, `inventory`, `cart`, `checkout`) |
| By tag | `./run.sh tag smoke` |
| Parallel test suites | `./run.sh parallel-suite 4` |
| Parallel browsers | `./run.sh parallel-browser chrome firefox edge` |
| Other browser / headless | `BROWSER=firefox HEADLESS=true ./run.sh all` |

Without the script:

```bash
robot --outputdir results --include TC-WEB-016 tests                      # single test
robot --outputdir results --suite checkout tests                          # single suite
pabot --processes 4 --outputdir results tests                             # parallel suites
pabot --processes 4 --argumentfile1 config/browsers/chrome.args \
      --argumentfile2 config/browsers/firefox.args --outputdir results tests   # parallel browsers
```

In a parallel-browser run each test appears once per browser and is tagged `browser-<name>`,
so `report.html` shows pass/fail statistics per browser.

## Structure

```
web-automation/
|-- config/
|   |-- environment.py               base URL, browser, headless, timeouts (env / .env driven)
|   `-- browsers/*.args              one pabot argument file per browser
|-- resources/
|   |-- common/browser.resource      browser lifecycle + wait-safe actions
|   |-- libraries/BrowserOptions.py  browser options factory (chrome / edge / firefox)
|   |-- data/                        users and checkout customers
|   |-- page_object/<page>/          <page>_locator, <page>_keyword, <page>_description
|   `-- steps/                       Gherkin step definitions (Given / When / Then)
|-- tests/<feature>/                 one suite per feature
|-- run.sh / setup.sh / requirements.txt
`-- results/<timestamp>/             report.html, log.html, screenshots, metrics dashboard
```

To add a browser, create `config/browsers/<name>.args` containing `--variable BROWSER:<name>`.

## Coverage

| Id | Feature | Scenario |
|----|---------|----------|
| TC-WEB-001 | Login | Standard user logs in with valid credentials |
| TC-WEB-002 | Login | Locked out user cannot log in |
| TC-WEB-003 | Login | Invalid password is rejected |
| TC-WEB-004 | Login | Username is required |
| TC-WEB-005 | Login | Password is required |
| TC-WEB-006 | Login | Logged in user can log out |
| TC-WEB-007 | Inventory | Catalogue lists all products (default A-Z order) |
| TC-WEB-008 | Inventory | Sort by name Z to A |
| TC-WEB-009 | Inventory | Sort by price low to high |
| TC-WEB-010 | Inventory | Sort by price high to low |
| TC-WEB-011 | Inventory | Adding products updates the cart badge |
| TC-WEB-012 | Inventory | Removing a product clears the cart badge |
| TC-WEB-013 | Cart | Cart shows the added products |
| TC-WEB-014 | Cart | Product can be removed from the cart |
| TC-WEB-015 | Cart | Continue shopping keeps the cart content |
| TC-WEB-016 | Checkout | Purchase end to end |
| TC-WEB-017 | Checkout | Item total equals the sum of item prices |
| TC-WEB-018 | Checkout | First name is required |
| TC-WEB-019 | Checkout | Last name is required |
| TC-WEB-020 | Checkout | Postal code is required |
