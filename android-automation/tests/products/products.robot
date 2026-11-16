*** Settings ***
Documentation       Feature: Product catalogue
...                 As a customer I want to browse and sort products and add them to my cart.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/products_steps.resource
Suite Setup         Prepare Device And Appium Server
Suite Teardown      Release Device And Appium Server
Test Setup          Launch Application
Test Teardown       Close Application Under Test
Test Tags           android    products


*** Test Cases ***
TC-MOB-007 Adding a product updates the cart badge
    [Tags]    TC-MOB-007    smoke    positive
    Given the user is logged in as "standard" user
    When the user adds products to the cart    Sauce Labs Backpack
    Then the cart badge should show "1"

TC-MOB-008 Adding several products updates the cart badge
    [Tags]    TC-MOB-008    regression    positive
    Given the user is logged in as "standard" user
    When the user adds products to the cart    Sauce Labs Backpack    Sauce Labs Bike Light
    Then the cart badge should show "2"

TC-MOB-009 Removing a product on the products screen clears the cart badge
    [Tags]    TC-MOB-009    regression    positive
    Given the user is logged in as "standard" user
    And the user adds products to the cart    Sauce Labs Backpack
    When the user removes "Sauce Labs Backpack" from the products screen
    Then the cart badge should not be displayed

TC-MOB-010 Products can be sorted by price low to high
    [Tags]    TC-MOB-010    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_PRICE_ASC}"
    Then the first product price should be "${CHEAPEST_PRODUCT_PRICE}"

TC-MOB-011 Products can be sorted by price high to low
    [Tags]    TC-MOB-011    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_PRICE_DESC}"
    Then the first product price should be "${MOST_EXPENSIVE_PRODUCT_PRICE}"

TC-MOB-012 Products can be sorted by name Z to A
    [Tags]    TC-MOB-012    regression    positive    sorting
    Given the user is logged in as "standard" user
    When the user sorts products by "${SORT_NAME_DESC}"
    Then the first product name should be "${FIRST_PRODUCT_NAME_DESC}"
