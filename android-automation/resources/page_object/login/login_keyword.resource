*** Settings ***
Documentation       Screen object: Login screen.
Resource            ../../common/mobile_actions.resource
Resource            login_locator.resource
Resource            login_description.resource


*** Keywords ***
Login Screen Should Be Displayed
    Wait Until Element Is Visible    ${LOGIN_USERNAME_INPUT}
    Element Should Be Visible    ${LOGIN_PASSWORD_INPUT}
    Element Should Be Visible    ${LOGIN_BUTTON}

Submit Login Form
    [Arguments]    ${username}    ${password}
    Type Into Element    ${LOGIN_USERNAME_INPUT}    ${username}
    Type Into Element    ${LOGIN_PASSWORD_INPUT}    ${password}
    Dismiss Keyboard
    Tap Element    ${LOGIN_BUTTON}

Login Error Should Be
    [Arguments]    ${expected_message}
    Element Text Should Contain    ${LOGIN_ERROR_MESSAGE}    ${expected_message}
