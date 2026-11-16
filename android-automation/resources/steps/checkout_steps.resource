*** Settings ***
Documentation       Gherkin step definitions: checkout flow.
Resource            ../page_object/checkout/checkout_keyword.resource
Resource            ../page_object/cart/cart_keyword.resource
Variables           ../data/checkout_data.py


*** Keywords ***
the user proceeds to checkout
    Proceed To Checkout
    Checkout Information Screen Should Be Displayed

the user submits checkout information of "${customer_type}" customer
    [Documentation]    ``customer_type`` is a key of CUSTOMERS in resources/data/checkout_data.py.
    VAR    ${customer}    ${CUSTOMERS}[${customer_type}]
    Submit Checkout Information    ${customer}[first_name]    ${customer}[last_name]    ${customer}[postal_code]

the checkout overview should list products
    [Arguments]    @{product_names}
    Checkout Overview Screen Should Be Displayed
    FOR    ${product_name}    IN    @{product_names}
        Overview Should List Product    ${product_name}
    END

the user finishes the checkout
    Finish Checkout

the order confirmation should be displayed
    Order Confirmation Should Be Displayed

the user goes back home
    Back To Home

the checkout error should be
    [Arguments]    ${expected_message}
    Checkout Error Should Be    ${expected_message}
    Checkout Information Screen Should Be Displayed
