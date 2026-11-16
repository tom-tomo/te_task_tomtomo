*** Settings ***
Documentation       DELETE /users/{id} - delete user.
Resource            ../../resources/endpoints/users_api.resource
Suite Setup         Open API Session
Suite Teardown      Close API Session
Test Tags           api    users    delete-user


*** Test Cases ***
TC-API-012 Delete an existing user
    [Documentation]    Deletion succeeds with 204 No Content and an empty body.
    [Tags]    TC-API-012    smoke    positive
    ${response}=    Delete User    ${EXISTING_USER_ID}
    Response Status Should Be    ${response}    204
    Response Time Should Be Acceptable    ${response}
    Response Body Should Be Empty    ${response}
