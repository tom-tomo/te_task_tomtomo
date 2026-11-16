*** Settings ***
Documentation       Gherkin step definitions: authentication.
Resource            ../page_object/login/login_keyword.resource
Resource            ../page_object/products/products_keyword.resource
Resource            ../page_object/navigation/navigation_keyword.resource
Variables           ../data/users.py


*** Keywords ***
the user is on the login screen
    Login Screen Should Be Displayed

the user logs in as "${user_type}" user
    [Documentation]    ``user_type`` is a key of USERS in resources/data/users.py.
    VAR    ${account}    ${USERS}[${user_type}]
    Submit Login Form    ${account}[username]    ${account}[password]

the user is logged in as "${user_type}" user
    [Documentation]    Precondition step: login and land on the products screen.
    Login Screen Should Be Displayed
    VAR    ${account}    ${USERS}[${user_type}]
    Submit Login Form    ${account}[username]    ${account}[password]
    Products Screen Should Be Displayed

the user logs out
    Logout From Menu

the login screen should be displayed
    Login Screen Should Be Displayed

the login error should be
    [Arguments]    ${expected_message}
    Login Error Should Be    ${expected_message}
    Login Screen Should Be Displayed
