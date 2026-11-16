*** Settings ***
Documentation       GET /users/{id} - get user detail.
Resource            ../../resources/endpoints/users_api.resource
Suite Setup         Open API Session
Suite Teardown      Close API Session
Test Tags           api    users    get-user


*** Test Cases ***
TC-API-007 Get an existing user returns the user detail
    [Documentation]    Detail of a known user is returned with a valid contract and the requested id.
    [Tags]    TC-API-007    smoke    positive    contract
    ${response}=    Get User    ${EXISTING_USER_ID}
    Response Status Should Be    ${response}    200
    Response Time Should Be Acceptable    ${response}
    Response Should Match Schema    ${response}    user_detail
    Should Be Equal As Integers    ${response.json()}[data][id]    ${EXISTING_USER_ID}

TC-API-008 Get a non-existent user returns 404
    [Documentation]    Unknown id must be reported as "not found", never as a server error.
    [Tags]    TC-API-008    regression    negative
    ${response}=    Get User    ${NON_EXISTENT_USER_ID}
    Response Status Should Be    ${response}    404

TC-API-009 User detail is consistent with the list entry
    [Documentation]    The same user must expose identical data in the list and detail endpoints.
    [Tags]    TC-API-009    regression    positive    integration
    ${list_response}=    List Users
    Response Status Should Be    ${list_response}    200
    ${listed_user}=    Set Variable    ${list_response.json()}[data][0]
    ${detail_response}=    Get User    ${listed_user}[id]
    Response Status Should Be    ${detail_response}    200
    ${detail_user}=    Set Variable    ${detail_response.json()}[data]
    FOR    ${field}    IN    id    email    first_name    last_name    avatar
        Should Be Equal    ${detail_user}[${field}]    ${listed_user}[${field}]
        ...    msg=Field '${field}' differs between list and detail
    END
