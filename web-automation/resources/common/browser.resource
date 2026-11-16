*** Settings ***
Documentation       Browser lifecycle shared by every suite (setup / teardown hooks).
Variables           ../../config/environment.py
Library             Collections
Library             SeleniumLibrary    timeout=${EXPLICIT_WAIT}    run_on_failure=Capture Page Screenshot
Library             ../libraries/BrowserOptions.py


*** Keywords ***
Open Application Under Test
    [Documentation]    Test setup: starts a clean browser session on the application.
    ${options}=    Get Browser Options    ${BROWSER}    ${HEADLESS}
    IF    $REMOTE_URL
        Open Browser    ${BASE_URL}    ${BROWSER}    options=${options}    remote_url=${REMOTE_URL}
    ELSE
        Open Browser    ${BASE_URL}    ${BROWSER}    options=${options}
    END
    Set Window Size    ${WINDOW_WIDTH}    ${WINDOW_HEIGHT}
    Set Tags    browser-${BROWSER}

Close Application Under Test
    [Documentation]    Test teardown: keeps evidence of failures, then always closes the browser.
    Run Keyword If Test Failed    Capture Failure Evidence
    Close All Browsers

Capture Failure Evidence
    Run Keyword And Ignore Error    Log Location
    Run Keyword And Ignore Error    Capture Page Screenshot

Wait And Click
    [Documentation]    Clicks only once the element is ready - removes timing flakiness.
    [Arguments]    ${locator}
    Wait Until Element Is Visible    ${locator}
    Wait Until Element Is Enabled    ${locator}
    Click Element    ${locator}

Wait And Input Text
    [Arguments]    ${locator}    ${text}
    Wait Until Element Is Visible    ${locator}
    Input Text    ${locator}    ${text}    clear=True

Get Texts Of Elements
    [Documentation]    Returns the visible text of every element matching the locator.
    [Arguments]    ${locator}
    Wait Until Element Is Visible    ${locator}
    VAR    @{texts}
    @{elements}=    Get WebElements    ${locator}
    FOR    ${element}    IN    @{elements}
        ${text}=    Get Text    ${element}
        Append To List    ${texts}    ${text}
    END
    RETURN    ${texts}

Convert Prices To Numbers
    [Documentation]    ["$29.99", "$9.99"] -> [29.99, 9.99]
    [Arguments]    ${price_texts}
    ${numbers}=    Evaluate    [float(p.replace('$', '').strip()) for p in $price_texts]
    RETURN    ${numbers}
