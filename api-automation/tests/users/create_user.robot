*** Settings ***
Documentation       POST /users - create user.
Resource            ../../resources/endpoints/users_api.resource
Suite Setup         Open API Session
Suite Teardown      Close API Session
Test Tags           api    users    create-user


*** Test Cases ***
TC-API-005 Create user with a valid payload
    [Documentation]    New user is created; payload is echoed with a server-generated id and timestamp.
    [Tags]    TC-API-005    smoke    positive    contract
    ${response}=    Create User    ${NEW_USER}
    Response Status Should Be    ${response}    201
    Response Time Should Be Acceptable    ${response}
    Response Should Match Schema    ${response}    user_created
    Response Field Should Be    ${response}    name    ${NEW_USER}[name]
    Response Field Should Be    ${response}    job    ${NEW_USER}[job]

TC-API-006 Create user generates a unique id per request
    [Documentation]    Two consecutive creations must never share the same identifier.
    [Tags]    TC-API-006    regression    positive
    ${first}=    Create User    ${NEW_USER}
    ${second}=    Create User    ${NEW_USER}
    Response Status Should Be    ${first}    201
    Response Status Should Be    ${second}    201
    Should Not Be Equal As Strings    ${first.json()}[id]    ${second.json()}[id]
    ...    msg=Server returned the same id for two different create requests
