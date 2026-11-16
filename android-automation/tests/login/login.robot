*** Settings ***
Documentation       Feature: Login
...                 As a Swag Labs customer I want to sign in to the mobile app so that I can shop.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/products_steps.resource
Suite Setup         Prepare Device And Appium Server
Suite Teardown      Release Device And Appium Server
Test Setup          Launch Application
Test Teardown       Close Application Under Test
Test Tags           android    login


*** Test Cases ***
TC-MOB-001 Standard user can log in with valid credentials
    [Tags]    TC-MOB-001    smoke    positive
    Given the user is on the login screen
    When the user logs in as "standard" user
    Then the products screen should be displayed

TC-MOB-002 Locked out user cannot log in
    [Tags]    TC-MOB-002    regression    negative
    Given the user is on the login screen
    When the user logs in as "locked_out" user
    Then the login error should be    ${LOGIN_ERROR_LOCKED_OUT}

TC-MOB-003 User cannot log in with an invalid password
    [Tags]    TC-MOB-003    regression    negative
    Given the user is on the login screen
    When the user logs in as "invalid_password" user
    Then the login error should be    ${LOGIN_ERROR_INVALID}

TC-MOB-004 User cannot log in without a username
    [Tags]    TC-MOB-004    regression    negative    validation
    Given the user is on the login screen
    When the user logs in as "empty_username" user
    Then the login error should be    ${LOGIN_ERROR_NO_USERNAME}

TC-MOB-005 User cannot log in without a password
    [Tags]    TC-MOB-005    regression    negative    validation
    Given the user is on the login screen
    When the user logs in as "empty_password" user
    Then the login error should be    ${LOGIN_ERROR_NO_PASSWORD}

TC-MOB-006 Logged in user can log out
    [Tags]    TC-MOB-006    smoke    positive
    Given the user is logged in as "standard" user
    When the user logs out
    Then the login screen should be displayed
