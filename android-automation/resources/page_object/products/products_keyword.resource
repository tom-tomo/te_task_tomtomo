*** Settings ***
Documentation       Screen object: Products screen.
Library             String
Resource            ../../common/mobile_actions.resource
Resource            ../navigation/navigation_keyword.resource
Resource            products_locator.resource
Resource            products_description.resource


*** Keywords ***
Products Screen Should Be Displayed
    Wait Until Element Is Visible    ${PRODUCTS_SCREEN}
    Wait Until Element Is Visible    ${PRODUCTS_ITEM_TITLE}

Bring Product Button Into View
    [Documentation]    Scrolls until the product's action button is on screen.
    [Arguments]    ${product_name}    ${button_locator}
    Scroll To Text    ${product_name}
    FOR    ${attempt}    IN RANGE    3
        ${present}=    Is Element Present    ${button_locator}
        IF    ${present}    BREAK
        Swipe Up
    END
    Wait Until Element Is Visible    ${button_locator}

Add Product To Cart
    [Arguments]    ${product_name}
    ${add_button}=    Replace String    ${PRODUCTS_ADD_BUTTON_TPL}    PRODUCT_NAME    ${product_name}
    ${remove_button}=    Replace String    ${PRODUCTS_REMOVE_BUTTON_TPL}    PRODUCT_NAME    ${product_name}
    Bring Product Button Into View    ${product_name}    ${add_button}
    Click Element    ${add_button}
    Wait Until Page Contains Element    ${remove_button}

Remove Product From Products Screen
    [Arguments]    ${product_name}
    ${add_button}=    Replace String    ${PRODUCTS_ADD_BUTTON_TPL}    PRODUCT_NAME    ${product_name}
    ${remove_button}=    Replace String    ${PRODUCTS_REMOVE_BUTTON_TPL}    PRODUCT_NAME    ${product_name}
    Bring Product Button Into View    ${product_name}    ${remove_button}
    Click Element    ${remove_button}
    Wait Until Page Contains Element    ${add_button}

Sort Products By
    [Arguments]    ${sort_label}
    ${option}=    Replace String    ${PRODUCTS_SORT_OPTION_TPL}    OPTION_LABEL    ${sort_label}
    Tap Element    ${PRODUCTS_SORT_BUTTON}
    Tap Element    ${option}
    Wait Until Element Is Visible    ${PRODUCTS_ITEM_TITLE}

First Product Price Should Be
    [Arguments]    ${expected_price}
    Element Text Should Equal    ${PRODUCTS_FIRST_ITEM_PRICE}    ${expected_price}

First Product Name Should Be
    [Arguments]    ${expected_name}
    Element Text Should Equal    ${PRODUCTS_FIRST_ITEM_TITLE}    ${expected_name}
