*** Settings ***
Documentation       Transport layer: session lifecycle, generic request sender and
...                 response assertions shared by every endpoint.
Library             Collections
Library             RequestsLibrary
Library             ../libraries/JsonSchemaLibrary.py
Variables           ../../config/environment.py


*** Variables ***
${SESSION_ALIAS}    reqres
${SCHEMA_DIR}       ${CURDIR}/../schemas


*** Keywords ***
Open API Session
    [Documentation]    Creates the authenticated session reused by all requests in a suite.
    Should Not Be Empty    ${API_KEY}
    ...    msg=REQRES_API_KEY is not set. Copy .env.example to .env and add your free key from https://app.reqres.in
    VAR    &{headers}    Content-Type=application/json    Accept=application/json    x-api-key=${API_KEY}
    Create Session    ${SESSION_ALIAS}    ${BASE_URL}    headers=${headers}
    ...    timeout=${REQUEST_TIMEOUT}    disable_warnings=1

Close API Session
    Delete All Sessions

Send API Request
    [Documentation]    Sends a request through the shared session and returns the raw response.
    ...    The status code is never asserted here so tests can verify negative paths.
    [Arguments]    ${method}    ${path}    ${payload}=${NONE}    ${params}=${NONE}
    ${response}=    Run Keyword    ${method} On Session    ${SESSION_ALIAS}    ${path}
    ...    json=${payload}    params=${params}    expected_status=any
    Log    ${method} ${path} -> ${response.status_code} in ${response.elapsed.total_seconds()}s
    RETURN    ${response}

Response Status Should Be
    [Arguments]    ${response}    ${expected_status}
    Status Should Be    ${expected_status}    ${response}

Response Status Should Be One Of
    [Arguments]    ${response}    @{expected_statuses}
    ${actual}=    Convert To String    ${response.status_code}
    List Should Contain Value    ${expected_statuses}    ${actual}
    ...    msg=Unexpected status ${actual}. Expected one of: ${expected_statuses}

Response Time Should Be Acceptable
    [Documentation]    Guards the agreed response-time budget (MAX_RESPONSE_TIME seconds).
    [Arguments]    ${response}
    ${elapsed}=    Evaluate    $response.elapsed.total_seconds()
    Should Be True    ${elapsed} <= ${MAX_RESPONSE_TIME}
    ...    msg=Response took ${elapsed}s, budget is ${MAX_RESPONSE_TIME}s

Response Should Match Schema
    [Arguments]    ${response}    ${schema_name}
    Validate Json Schema    ${response.json()}    ${SCHEMA_DIR}/${schema_name}.json

Response Body Should Be Empty
    [Arguments]    ${response}
    Should Be Empty    ${response.text}    msg=Expected an empty body but got: ${response.text}

Response Field Should Be
    [Documentation]    Asserts a top-level field of the JSON body.
    [Arguments]    ${response}    ${field}    ${expected}
    ${body}=    Set Variable    ${response.json()}
    Dictionary Should Contain Key    ${body}    ${field}    msg=Field '${field}' is missing from the response
    Should Be Equal As Strings    ${body}[${field}]    ${expected}
    ...    msg=Field '${field}' has an unexpected value
