*** Settings ***
Documentation       Gherkin step definitions: cart screen.
Resource            ../page_object/cart/cart_keyword.resource
Resource            ../page_object/navigation/navigation_keyword.resource


*** Keywords ***
the user opens the cart
    Open Cart
    Cart Screen Should Be Displayed

the cart should contain products
    [Arguments]    @{product_names}
    FOR    ${product_name}    IN    @{product_names}
        Cart Should Contain Product    ${product_name}
    END

the user removes the product from the cart
    Remove First Product From Cart

the cart should be empty
    Cart Should Be Empty

the user continues shopping
    Continue Shopping
