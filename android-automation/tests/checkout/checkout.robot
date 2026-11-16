*** Settings ***
Documentation       Feature: Checkout
...                 As a customer I want to pay for the products in my cart.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/products_steps.resource
Resource            ../../resources/steps/cart_steps.resource
Resource            ../../resources/steps/checkout_steps.resource
Suite Setup         Prepare Device And Appium Server
Suite Teardown      Release Device And Appium Server
Test Setup          Launch Application
Test Teardown       Close Application Under Test
Test Tags           android    checkout


*** Test Cases ***
TC-MOB-016 Customer can complete a purchase end to end
    [Tags]    TC-MOB-016    smoke    positive    e2e
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "valid" customer
    And the checkout overview should list products    Sauce Labs Backpack
    And the user finishes the checkout
    Then the order confirmation should be displayed

TC-MOB-017 Customer returns to products after completing a purchase
    [Tags]    TC-MOB-017    regression    positive    e2e
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Bike Light
    And the user opens the cart
    And the user proceeds to checkout
    And the user submits checkout information of "valid" customer
    And the user finishes the checkout
    When the user goes back home
    Then the products screen should be displayed
    And the cart badge should not be displayed

TC-MOB-018 Checkout requires a first name
    [Tags]    TC-MOB-018    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_first_name" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_FIRST_NAME}

TC-MOB-019 Checkout requires a last name
    [Tags]    TC-MOB-019    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_last_name" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_LAST_NAME}

TC-MOB-020 Checkout requires a postal code
    [Tags]    TC-MOB-020    regression    negative    validation
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user proceeds to checkout
    And the user submits checkout information of "missing_postal_code" customer
    Then the checkout error should be    ${CHECKOUT_ERROR_POSTAL_CODE}
