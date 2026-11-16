*** Settings ***
Documentation       Feature: Login
...                 As a Swag Labs customer I want to sign in so that I can shop.
Resource            ../../resources/steps/login_steps.resource
Resource            ../../resources/steps/inventory_steps.resource
Test Setup          Open Application Under Test
Test Teardown       Close Application Under Test
Test Tags           web    login


*** Test Cases ***
TC-WEB-001 Standard user can log in with valid credentials
    [Tags]    TC-WEB-001    smoke    positive
    Given the user is on the login page
    When the user logs in as "standard" user
    Then the products page should be displayed

TC-WEB-002 Locked out user cannot log in
    [Tags]    TC-WEB-002    regression    negative
    Given the user is on the login page
    When the user logs in as "locked_out" user
    Then the login error should be    ${LOGIN_ERROR_LOCKED_OUT}

TC-WEB-003 User cannot log in with an invalid password
    [Tags]    TC-WEB-003    regression    negative
    Given the user is on the login page
    When the user logs in as "invalid_password" user
    Then the login error should be    ${LOGIN_ERROR_INVALID}

TC-WEB-004 User cannot log in without a username
    [Tags]    TC-WEB-004    regression    negative    validation
    Given the user is on the login page
    When the user logs in as "empty_username" user
    Then the login error should be    ${LOGIN_ERROR_NO_USERNAME}

TC-WEB-005 User cannot log in without a password
    [Tags]    TC-WEB-005    regression    negative    validation
    Given the user is on the login page
    When the user logs in as "empty_password" user
    Then the login error should be    ${LOGIN_ERROR_NO_PASSWORD}

TC-WEB-006 Logged in user can log out
    [Tags]    TC-WEB-006    smoke    positive
    Given the user is logged in as "standard" user
    When the user logs out
    Then the login page should be displayed
