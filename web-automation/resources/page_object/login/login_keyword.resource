*** Settings ***
Documentation       Page object: Login page.
Resource            ../../common/browser.resource
Resource            login_locator.resource
Resource            login_description.resource


*** Keywords ***
Login Page Should Be Displayed
    Wait Until Element Is Visible    ${LOGIN_BUTTON}
    Element Should Be Visible    ${LOGIN_USERNAME_INPUT}
    Element Should Be Visible    ${LOGIN_PASSWORD_INPUT}
    Title Should Be    ${LOGIN_PAGE_TITLE}

Submit Login Form
    [Arguments]    ${username}    ${password}
    Wait And Input Text    ${LOGIN_USERNAME_INPUT}    ${username}
    Wait And Input Text    ${LOGIN_PASSWORD_INPUT}    ${password}
    Wait And Click    ${LOGIN_BUTTON}

Login Error Should Be
    [Arguments]    ${expected_message}
    Wait Until Element Is Visible    ${LOGIN_ERROR_MESSAGE}
    Element Text Should Be    ${LOGIN_ERROR_MESSAGE}    ${expected_message}
