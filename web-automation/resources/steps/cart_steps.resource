*** Settings ***
Documentation       Gherkin step definitions: cart page.
Resource            ../page_object/cart/cart_keyword.resource
Resource            ../page_object/navigation/navigation_keyword.resource


*** Keywords ***
the user opens the cart
    Open Cart
    Cart Page Should Be Displayed

the cart should contain products
    [Arguments]    @{product_names}
    ${expected_count}=    Get Length    ${product_names}
    Cart Item Count Should Be    ${expected_count}
    FOR    ${product_name}    IN    @{product_names}
        Cart Should Contain Product    ${product_name}
    END

the user removes "${product_name}" from the cart
    Remove Product From Cart    ${product_name}

the cart should be empty
    Cart Should Be Empty

the user continues shopping
    Continue Shopping
