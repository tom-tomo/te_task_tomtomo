*** Settings ***
Documentation       Service object for the /users resource: one keyword per endpoint.
...                 Keywords only send requests and return responses - assertions live in the tests.
Resource            ../common/api_client.resource
Variables           ../data/users_data.py


*** Variables ***
${USERS_PATH}       /users


*** Keywords ***
List Users
    [Documentation]    GET /users
    [Arguments]    ${page}=${NONE}    ${per_page}=${NONE}
    VAR    &{params}
    IF    $page is not None    Set To Dictionary    ${params}    page=${page}
    IF    $per_page is not None    Set To Dictionary    ${params}    per_page=${per_page}
    ${response}=    Send API Request    GET    ${USERS_PATH}    params=${params}
    RETURN    ${response}

Get User
    [Documentation]    GET /users/{id}
    [Arguments]    ${user_id}
    ${response}=    Send API Request    GET    ${USERS_PATH}/${user_id}
    RETURN    ${response}

Create User
    [Documentation]    POST /users
    [Arguments]    ${payload}
    ${response}=    Send API Request    POST    ${USERS_PATH}    payload=${payload}
    RETURN    ${response}

Update User
    [Documentation]    PUT /users/{id}
    [Arguments]    ${user_id}    ${payload}
    ${response}=    Send API Request    PUT    ${USERS_PATH}/${user_id}    payload=${payload}
    RETURN    ${response}

Delete User
    [Documentation]    DELETE /users/{id}
    [Arguments]    ${user_id}
    ${response}=    Send API Request    DELETE    ${USERS_PATH}/${user_id}
    RETURN    ${response}

List Users Without API Key
    [Documentation]    GET /users with no credentials (session-less on purpose).
    ${response}=    GET    ${BASE_URL}${USERS_PATH}    expected_status=any    timeout=${REQUEST_TIMEOUT}
    RETURN    ${response}
