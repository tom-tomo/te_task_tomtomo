# Android Automation - Sauce Labs Sample App 2.5.0

Robot Framework + AppiumLibrary (UiAutomator2), written in Gherkin style on top of screen objects.

## Prerequisites

- Python 3.10+
- Node.js 20+ and Appium with the UiAutomator2 driver:
  ```bash
  npm install -g appium
  appium driver install uiautomator2
  ```
- Android SDK platform-tools (`adb` on PATH, `ANDROID_HOME` set) and Java 11+
- At least one emulator or USB-debugging device visible in `adb devices`
- The APK `Android.SauceLabs.Mobile.Sample.app.2.5.0.apk`. By default it is read from the
  `Automation Test Lab` folder (two levels above this project); set `APP_PATH` in `.env` to use another location.

## Setup

```bash
./setup.sh        # creates .venv, installs requirements.txt, creates .env
# edit .env: ANDROID_UDID must match a device listed by `adb devices`
```

The Appium server is started and stopped by the suite itself. If a server is already listening
on the configured port it is reused and left running.

## Run

| Goal | Command |
|------|---------|
| Everything | `./run.sh all` |
| Single test case | `./run.sh test TC-MOB-016` |
| Single test suite | `./run.sh suite checkout` (`login`, `products`, `cart`, `checkout`) |
| By tag | `./run.sh tag smoke` |
| Parallel test suites | `./run.sh parallel-suite 2` |
| Parallel devices | `./run.sh parallel-device device1 device2` |

**Single test cases** - 
`.env`; for single test testcase, use device from this env

**Parallel test suites** - suites are distributed over the device pool in
`config/devices/devices.dat`; each suite takes one free device. Use as many processes as devices.

**Parallel devices** - every suite runs on every device listed
(`config/devices/<name>.args`), all devices at the same time. Results are tagged `device-<name>`,
so `report.html` shows pass/fail statistics per device.

For both modes edit the `udid` values to match `adb devices`. Each device needs its own
`appium_port` and `system_port`.

Without the script:

```bash
robot --outputdir results --include TC-MOB-016 tests                      # single test
robot --outputdir results --suite checkout tests                          # single suite
pabot --processes 2 --resourcefile config/devices/devices.dat \
      --variable EXECUTION_MODE:pool --outputdir results tests            # parallel suites
pabot --processes 2 --argumentfile1 config/devices/device1.args \
      --argumentfile2 config/devices/device2.args --outputdir results tests    # parallel devices
```

## Structure

```
android-automation/
|-- config/
|   |-- environment.py               app, device, Appium and timeout settings (env / .env driven)
|   `-- devices/                     devices.dat (device pool) and <device>.args (one per device)
|-- resources/
|   |-- common/app_session.resource  device reservation, Appium server, app session hooks
|   |-- common/mobile_actions.resource   wait-safe taps, typing, scrolling
|   |-- libraries/AppiumServer.py    starts / stops the Appium server
|   |-- data/                        users and checkout customers
|   |-- page_object/<screen>/        <screen>_locator, <screen>_keyword, <screen>_description
|   `-- steps/                       Gherkin step definitions (Given / When / Then)
|-- tests/<feature>/                 one suite per feature
|-- run.sh / setup.sh / requirements.txt
`-- results/<timestamp>/             report.html, log.html, screenshots, Appium log, metrics dashboard
```

To add a device, append a section to `devices.dat` and create `config/devices/<name>.args`.

## Coverage

| Id | Feature | Scenario |
|----|---------|----------|
| TC-MOB-001 | Login | Standard user logs in with valid credentials |
| TC-MOB-002 | Login | Locked out user cannot log in |
| TC-MOB-003 | Login | Invalid password is rejected |
| TC-MOB-004 | Login | Username is required |
| TC-MOB-005 | Login | Password is required |
| TC-MOB-006 | Login | Logged in user can log out |
| TC-MOB-007 | Products | Adding a product updates the cart badge |
| TC-MOB-008 | Products | Adding several products updates the cart badge |
| TC-MOB-009 | Products | Removing a product clears the cart badge |
| TC-MOB-010 | Products | Sort by price low to high |
| TC-MOB-011 | Products | Sort by price high to low |
| TC-MOB-012 | Products | Sort by name Z to A |
| TC-MOB-013 | Cart | Cart shows the added product |
| TC-MOB-014 | Cart | Product can be removed from the cart |
| TC-MOB-015 | Cart | Continue shopping keeps the cart content |
| TC-MOB-016 | Checkout | Purchase end to end |
| TC-MOB-017 | Checkout | Back home after purchase, cart is emptied |
| TC-MOB-018 | Checkout | First name is required |
| TC-MOB-019 | Checkout | Last name is required |
| TC-MOB-020 | Checkout | Postal code is required |
