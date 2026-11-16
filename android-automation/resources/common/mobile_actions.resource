*** Settings ***
Documentation       Reusable, wait-safe UI actions built on AppiumLibrary.
Resource            app_session.resource


*** Keywords ***
Tap Element
    [Documentation]    Taps only once the element is visible - removes timing flakiness.
    [Arguments]    ${locator}
    Wait Until Element Is Visible    ${locator}
    Click Element    ${locator}

Type Into Element
    [Arguments]    ${locator}    ${text}
    Wait Until Element Is Visible    ${locator}
    Clear Text    ${locator}
    IF    $text != ''    Input Text    ${locator}    ${text}

Element Text Should Equal
    [Arguments]    ${locator}    ${expected_text}
    Wait Until Element Is Visible    ${locator}
    ${actual_text}=    Get Text    ${locator}
    Should Be Equal As Strings    ${actual_text}    ${expected_text}

Element Text Should Contain
    [Arguments]    ${locator}    ${expected_text}
    Wait Until Element Is Visible    ${locator}
    ${actual_text}=    Get Text    ${locator}
    Should Contain    ${actual_text}    ${expected_text}

Is Element Present
    [Documentation]    Returns ${TRUE}/${FALSE} without failing the test.
    [Arguments]    ${locator}
    ${present}=    Run Keyword And Return Status    Page Should Contain Element    ${locator}
    RETURN    ${present}

Scroll To Accessibility Id
    [Documentation]    Brings an element (found by content-desc) into view using UiScrollable.
    [Arguments]    ${accessibility_id}
    ${present}=    Is Element Present    accessibility_id=${accessibility_id}
    IF    not ${present}
        Run Keyword And Ignore Error    Page Should Contain Element
        ...    android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().description("${accessibility_id}"))
    END
    Wait Until Element Is Visible    accessibility_id=${accessibility_id}

Scroll To Text
    [Documentation]    Brings an element (found by exact text) into view using UiScrollable.
    [Arguments]    ${text}
    Run Keyword And Ignore Error    Page Should Contain Element
    ...    android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("${text}"))

Swipe Up
    [Documentation]    Scrolls the screen content up by roughly a quarter of the screen height.
    ${width}=    Get Window Width
    ${height}=    Get Window Height
    ${x}=    Evaluate    int(${width} * 0.5)
    ${start_y}=    Evaluate    int(${height} * 0.65)
    ${end_y}=    Evaluate    int(${height} * 0.40)
    Swipe    start_x=${x}    start_y=${start_y}    end_x=${x}    end_y=${end_y}

Dismiss Keyboard
    Run Keyword And Ignore Error    Hide Keyboard
