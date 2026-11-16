*** Settings ***
Documentation       Feature: Shopping cart
...                 As a customer I want to review and edit my cart before paying.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/products_steps.resource
Resource            ../../resources/steps/cart_steps.resource
Suite Setup         Prepare Device And Appium Server
Suite Teardown      Release Device And Appium Server
Test Setup          Launch Application
Test Teardown       Close Application Under Test
Test Tags           android    cart


*** Test Cases ***
TC-MOB-013 Cart shows the product that was added
    [Tags]    TC-MOB-013    smoke    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    When the user opens the cart
    Then the cart should contain products    Sauce Labs Backpack

TC-MOB-014 Product can be removed from the cart
    [Tags]    TC-MOB-014    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user removes the product from the cart
    Then the cart should be empty

TC-MOB-015 User can continue shopping from the cart
    [Tags]    TC-MOB-015    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user continues shopping
    Then the products screen should be displayed
    And the cart badge should show "1"
