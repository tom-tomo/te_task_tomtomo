*** Settings ***
Documentation       Feature: Checkout
...                 As a customer I want to pay for the products in my cart.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/inventory_steps.resource
Resource            ../../resources/steps/cart_steps.resource
Resource            ../../resources/steps/checkout_steps.resource
Test Setup          Open Application Under Test
Test Teardown       Close Application Under Test
Test Tags           web    checkout


*** Test Cases ***
TC-WEB-016 Customer can complete a purchase end to end
    [Tags]    TC-WEB-016    smoke    positive    e2e
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack    Sauce Labs Bike Light
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "valid" customer
    And the checkout overview should be displayed
    And the user finishes the checkout
    Then the order confirmation should be displayed
    And the cart badge should not be displayed

TC-WEB-017 Order overview total equals the sum of item prices
    [Tags]    TC-WEB-017    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack    Sauce Labs Bike Light    Sauce Labs Onesie
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "valid" customer
    Then the checkout overview should be displayed
    And the item total should equal the sum of item prices

TC-WEB-018 Checkout requires a first name
    [Tags]    TC-WEB-018    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_first_name" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_FIRST_NAME}

TC-WEB-019 Checkout requires a last name
    [Tags]    TC-WEB-019    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_last_name" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_LAST_NAME}

TC-WEB-020 Checkout requires a postal code
    [Tags]    TC-WEB-020    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_postal_code" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_POSTAL_CODE}
