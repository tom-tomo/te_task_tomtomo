*** Settings ***
Documentation       Gherkin step definitions: checkout flow.
Resource            ../page_object/checkout/checkout_keyword.resource
Resource            ../page_object/cart/cart_keyword.resource
Variables           ../data/checkout_data.py


*** Keywords ***
the user proceeds to checkout
    Proceed To Checkout
    Checkout Information Page Should Be Displayed

the user submits checkout information of "${customer_type}" customer
    [Documentation]    ``customer_type`` is a key of CUSTOMERS in resources/data/checkout_data.py.
    VAR    ${customer}    ${CUSTOMERS}[${customer_type}]
    Submit Checkout Information    ${customer}[first_name]    ${customer}[last_name]    ${customer}[postal_code]

the checkout overview should be displayed
    Checkout Overview Page Should Be Displayed

the item total should equal the sum of item prices
    Item Total Should Equal Sum Of Item Prices

the user finishes the checkout
    Finish Checkout

the order confirmation should be displayed
    Order Confirmation Should Be Displayed

the user goes back to products
    Back To Products

the checkout error should be
    [Arguments]    ${expected_message}
    Checkout Error Should Be    ${expected_message}
    Checkout Information Page Should Be Displayed
