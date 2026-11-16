*** Settings ***
Documentation       Feature: Product catalogue
...                 As a customer I want to browse and sort products and add them to my cart.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/inventory_steps.resource
Test Setup          Open Application Under Test
Test Teardown       Close Application Under Test
Test Tags           web    inventory


*** Test Cases ***
TC-WEB-007 Product catalogue lists all products
    [Tags]    TC-WEB-007    smoke    positive
    Given the user is logged in as "standard" user
    Then all products should be listed
    And the products should be sorted by name ascending

TC-WEB-008 Products can be sorted by name Z to A
    [Tags]    TC-WEB-008    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_NAME_DESC}"
    Then the products should be sorted by name descending

TC-WEB-009 Products can be sorted by price low to high
    [Tags]    TC-WEB-009    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_PRICE_ASC}"
    Then the products should be sorted by price ascending

TC-WEB-010 Products can be sorted by price high to low
    [Tags]    TC-WEB-010    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_PRICE_DESC}"
    Then the products should be sorted by price descending

TC-WEB-011 Adding products updates the cart badge
    [Tags]    TC-WEB-011    smoke    positive
    Given the user is logged in as "standard" user
    When the user adds products to the cart    Sauce Labs Backpack    Sauce Labs Bike Light
    Then the cart badge should show "2"

TC-WEB-012 Removing a product on the products page clears the cart badge
    [Tags]    TC-WEB-012    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    When the user removes "Sauce Labs Backpack" from the products page
    Then the cart badge should not be displayed
