*** Settings ***
Documentation       Screen object: Your Cart screen.
Library             String
Resource            ../../common/mobile_actions.resource
Resource            ../navigation/navigation_keyword.resource
Resource            cart_locator.resource


*** Keywords ***
Cart Screen Should Be Displayed
    Wait Until Element Is Visible    ${CART_SCREEN}

Cart Should Contain Product
    [Arguments]    ${product_name}
    ${item}=    Replace String    ${CART_ITEM_BY_NAME_TPL}    PRODUCT_NAME    ${product_name}
    Wait Until Page Contains Element    ${item}

Remove First Product From Cart
    Tap Element    ${CART_REMOVE_BUTTON}

Cart Should Be Empty
    Wait Until Page Does Not Contain Element    ${CART_ITEM}

Proceed To Checkout
    Scroll To Accessibility Id    ${CART_CHECKOUT_BUTTON_ID}
    Click Element    accessibility_id=${CART_CHECKOUT_BUTTON_ID}

Continue Shopping
    Scroll To Accessibility Id    ${CART_CONTINUE_SHOPPING_ID}
    Click Element    accessibility_id=${CART_CONTINUE_SHOPPING_ID}
