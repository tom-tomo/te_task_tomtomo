*** Settings ***
Documentation       Page object: Your Cart page.
Resource            ../../common/browser.resource
Resource            ../navigation/navigation_keyword.resource
Resource            ../inventory/inventory_keyword.resource
Resource            cart_locator.resource
Resource            cart_description.resource


*** Keywords ***
Cart Page Should Be Displayed
    Page Title Should Be    ${CART_PAGE_TITLE}
    Location Should Contain    /cart.html

Cart Should Contain Product
    [Arguments]    ${product_name}
    ${names}=    Get Texts Of Elements    ${CART_ITEM_NAME}
    List Should Contain Value    ${names}    ${product_name}    msg=Product '${product_name}' is not in the cart

Cart Should Be Empty
    Wait Until Page Does Not Contain Element    ${CART_ITEM}

Cart Item Count Should Be
    [Arguments]    ${expected_count}
    Page Should Contain Element    ${CART_ITEM}    limit=${expected_count}

Remove Product From Cart
    [Arguments]    ${product_name}
    ${slug}=    Get Product Slug    ${product_name}
    Wait And Click    ${CART_REMOVE_BUTTON_PREFIX}${slug}

Proceed To Checkout
    Wait And Click    ${CART_CHECKOUT_BUTTON}

Continue Shopping
    Wait And Click    ${CART_CONTINUE_SHOPPING}
