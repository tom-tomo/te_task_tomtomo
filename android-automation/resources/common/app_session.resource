*** Settings ***
Documentation       Device, Appium server and application session lifecycle (suite / test hooks).
Variables           ../../config/environment.py
Library             OperatingSystem
Library             AppiumLibrary    timeout=${EXPLICIT_WAIT}    run_on_failure=Nothing
Library             pabot.PabotLib
Library             ../libraries/AppiumServer.py


*** Keywords ***
Prepare Device And Appium Server
    [Documentation]    Suite setup. Reserves a device so two suites never drive the same device,
    ...    then makes sure an Appium server is available for it.
    ...    - pool mode: takes any free device from config/devices/devices.dat (parallel suites)
    ...    - single mode: uses UDID/APPIUM_PORT/SYSTEM_PORT given by config or argument file
    IF    '${EXECUTION_MODE}' == 'pool'
        Acquire Device From Pool
    ELSE
        Acquire Lock    device-${UDID}
    END
    Start Appium Server    ${APPIUM_HOST}    ${APPIUM_PORT}
    ...    ${OUTPUT DIR}${/}appium_${UDID}.log    ${APPIUM_START_TIMEOUT}
    Log To Console    \nDevice: ${DEVICE_NAME} (${UDID}) | Appium: ${APPIUM_HOST}:${APPIUM_PORT} | systemPort: ${SYSTEM_PORT}

Release Device And Appium Server
    [Documentation]    Suite teardown. Stops the server started by this suite and frees the device.
    Run Keyword And Ignore Error    Stop Appium Server
    IF    '${EXECUTION_MODE}' == 'pool'
        Run Keyword And Ignore Error    Release Value Set
    ELSE
        Run Keyword And Ignore Error    Release Lock    device-${UDID}
    END

Acquire Device From Pool
    Acquire Value Set
    ${udid}=    Get Value From Set    udid
    ${device_name}=    Get Value From Set    device_name
    ${appium_port}=    Get Value From Set    appium_port
    ${system_port}=    Get Value From Set    system_port
    VAR    ${UDID}    ${udid}    scope=SUITE
    VAR    ${DEVICE_NAME}    ${device_name}    scope=SUITE
    VAR    ${APPIUM_PORT}    ${appium_port}    scope=SUITE
    VAR    ${SYSTEM_PORT}    ${system_port}    scope=SUITE

Launch Application
    [Documentation]    Test setup. Installs (if needed) and starts the app with clean data,
    ...    so every test begins on the login screen and is independent of the others.
    File Should Exist    ${APP_PATH}    msg=APK not found: ${APP_PATH} (set APP_PATH in .env)
    ${system_port}=    Convert To Integer    ${SYSTEM_PORT}
    Open Application    http://${APPIUM_HOST}:${APPIUM_PORT}
    ...    platformName=Android
    ...    automationName=UiAutomator2
    ...    udid=${UDID}
    ...    deviceName=${DEVICE_NAME}
    ...    app=${APP_PATH}
    ...    appPackage=${APP_PACKAGE}
    ...    appActivity=${APP_ACTIVITY}
    ...    appWaitActivity=${APP_WAIT_ACTIVITY}
    ...    systemPort=${system_port}
    ...    noReset=${FALSE}
    ...    autoGrantPermissions=${TRUE}
    ...    newCommandTimeout=${NEW_COMMAND_TIMEOUT}
    Set Tags    device-${DEVICE_NAME}

Close Application Under Test
    [Documentation]    Test teardown. Keeps evidence of failures, then always ends the session.
    Run Keyword If Test Failed    Run Keyword And Ignore Error    Capture Page Screenshot
    Run Keyword And Ignore Error    Close Application
