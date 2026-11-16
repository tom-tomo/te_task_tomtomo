*** Settings ***
Documentation       Page object: Checkout flow (information -> overview -> complete).
Resource            ../../common/browser.resource
Resource            ../navigation/navigation_keyword.resource
Resource            checkout_locator.resource
Resource            checkout_description.resource


*** Keywords ***
Checkout Information Page Should Be Displayed
    Page Title Should Be    ${CHECKOUT_INFO_TITLE}

Submit Checkout Information
    [Arguments]    ${first_name}    ${last_name}    ${postal_code}
    Wait And Input Text    ${CHECKOUT_FIRST_NAME_INPUT}    ${first_name}
    Wait And Input Text    ${CHECKOUT_LAST_NAME_INPUT}    ${last_name}
    Wait And Input Text    ${CHECKOUT_POSTAL_CODE_INPUT}    ${postal_code}
    Wait And Click    ${CHECKOUT_CONTINUE_BUTTON}

Checkout Error Should Be
    [Arguments]    ${expected_message}
    Wait Until Element Is Visible    ${CHECKOUT_ERROR_MESSAGE}
    Element Text Should Be    ${CHECKOUT_ERROR_MESSAGE}    ${expected_message}

Checkout Overview Page Should Be Displayed
    Page Title Should Be    ${CHECKOUT_OVERVIEW_TITLE}

Item Total Should Equal Sum Of Item Prices
    [Documentation]    "Item total: $39.98" must equal the sum of the listed item prices.
    ${price_texts}=    Get Texts Of Elements    ${CHECKOUT_ITEM_PRICE}
    ${prices}=    Convert Prices To Numbers    ${price_texts}
    ${expected_total}=    Evaluate    round(sum($prices), 2)
    ${label}=    Get Text    ${CHECKOUT_ITEM_TOTAL_LABEL}
    ${actual_total}=    Evaluate    float($label.split('$')[-1])
    Should Be Equal As Numbers    ${actual_total}    ${expected_total}    precision=2
    ...    msg=Item total does not match the sum of item prices

Finish Checkout
    Wait And Click    ${CHECKOUT_FINISH_BUTTON}

Order Confirmation Should Be Displayed
    Page Title Should Be    ${CHECKOUT_COMPLETE_TITLE}
    Element Text Should Be    ${CHECKOUT_COMPLETE_HEADER}    ${CHECKOUT_THANK_YOU_MESSAGE}

Back To Products
    Wait And Click    ${CHECKOUT_BACK_HOME_BUTTON}
