*** Settings ***
Documentation       PUT /users/2 - update user.
Resource            ../../resources/endpoints/users_api.resource
Suite Setup         Open API Session
Suite Teardown      Close API Session
Test Tags           api    users    update-user


*** Test Cases ***
TC-API-010 Update user with a full payload
    [Documentation]    Updated values are echoed together with an update timestamp.
    [Tags]    TC-API-010    smoke    positive    contract
    ${response}=    Update User    ${EXISTING_USER_ID}    ${UPDATED_USER}
    Response Status Should Be    ${response}    200
    Response Time Should Be Acceptable    ${response}
    Response Should Match Schema    ${response}    user_updated
    Response Field Should Be    ${response}    name    ${UPDATED_USER}[name]
    Response Field Should Be    ${response}    job    ${UPDATED_USER}[job]

TC-API-011 Update user with a partial payload
    [Documentation]    Sending only the changed attribute is accepted and echoed back.
    [Tags]    TC-API-011    regression    positive
    ${response}=    Update User    ${EXISTING_USER_ID}    ${PARTIAL_UPDATE}
    Response Status Should Be    ${response}    200
    Response Should Match Schema    ${response}    user_updated
    Response Field Should Be    ${response}    job    ${PARTIAL_UPDATE}[job]
