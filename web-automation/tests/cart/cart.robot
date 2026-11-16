*** Settings ***
Documentation       Feature: Shopping cart
...                 As a customer I want to review and edit my cart before paying.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/inventory_steps.resource
Resource            ../../resources/steps/cart_steps.resource
Test Setup          Open Application Under Test
Test Teardown       Close Application Under Test
Test Tags           web    cart


*** Test Cases ***
TC-WEB-013 Cart shows the products that were added
    [Tags]    TC-WEB-013    smoke    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack    Sauce Labs Bolt T-Shirt
    When the user opens the cart
    Then the cart should contain products    Sauce Labs Backpack    Sauce Labs Bolt T-Shirt

TC-WEB-014 Product can be removed from the cart
    [Tags]    TC-WEB-014    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    And the user opens the cart
    When the user removes "Sauce Labs Backpack" from the cart
    Then the cart should be empty
    And the cart badge should not be displayed

TC-WEB-015 User can continue shopping from the cart
    [Tags]    TC-WEB-015    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Onesie
    And the user opens the cart
    When the user continues shopping
    Then the products page should be displayed
    And the cart badge should show "1"
