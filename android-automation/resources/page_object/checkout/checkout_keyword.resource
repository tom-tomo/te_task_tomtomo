*** Settings ***
Documentation       Screen object: Checkout flow (information -> overview -> complete).
Resource            ../../common/mobile_actions.resource
Resource            checkout_locator.resource
Resource            checkout_description.resource


*** Keywords ***
Checkout Information Screen Should Be Displayed
    Wait Until Element Is Visible    ${CHECKOUT_INFO_SCREEN}

Submit Checkout Information
    [Arguments]    ${first_name}    ${last_name}    ${postal_code}
    Type Into Element    ${CHECKOUT_FIRST_NAME_INPUT}    ${first_name}
    Type Into Element    ${CHECKOUT_LAST_NAME_INPUT}    ${last_name}
    Type Into Element    ${CHECKOUT_POSTAL_CODE_INPUT}    ${postal_code}
    Dismiss Keyboard
    Scroll To Accessibility Id    ${CHECKOUT_CONTINUE_BUTTON_ID}
    Click Element    accessibility_id=${CHECKOUT_CONTINUE_BUTTON_ID}

Checkout Error Should Be
    [Arguments]    ${expected_message}
    Element Text Should Contain    ${CHECKOUT_ERROR_MESSAGE}    ${expected_message}

Checkout Overview Screen Should Be Displayed
    Wait Until Element Is Visible    ${CHECKOUT_OVERVIEW_SCREEN}

Overview Should List Product
    [Arguments]    ${product_name}
    Wait Until Page Contains    ${product_name}

Finish Checkout
    Scroll To Accessibility Id    ${CHECKOUT_FINISH_BUTTON_ID}
    Click Element    accessibility_id=${CHECKOUT_FINISH_BUTTON_ID}

Order Confirmation Should Be Displayed
    Wait Until Element Is Visible    ${CHECKOUT_COMPLETE_SCREEN}
    Wait Until Page Contains    ${CHECKOUT_THANK_YOU_MESSAGE}

Back To Home
    Scroll To Accessibility Id    ${CHECKOUT_BACK_HOME_BUTTON_ID}
    Click Element    accessibility_id=${CHECKOUT_BACK_HOME_BUTTON_ID}
