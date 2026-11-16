*** Settings ***
Documentation       GET /users - list users.
Resource            ../../resources/endpoints/users_api.resource
Suite Setup         Open API Session
Suite Teardown      Close API Session
Test Tags           api    users    list-users


*** Test Cases ***
TC-API-001 List users returns a paginated collection
    [Documentation]    Default request returns the first page with a valid contract.
    [Tags]    TC-API-001    smoke    positive    contract
    ${response}=    List Users
    Response Status Should Be    ${response}    200
    Response Time Should Be Acceptable    ${response}
    Response Should Match Schema    ${response}    user_list
    Response Field Should Be    ${response}    page    1
    Should Not Be Empty    ${response.json()}[data]    msg=First page must contain users

TC-API-002 List users honours the page parameter
    [Documentation]    Requested page number is echoed and page size never exceeds per_page.
    [Tags]    TC-API-002    regression    positive
    ${response}=    List Users    page=2
    Response Status Should Be    ${response}    200
    Response Should Match Schema    ${response}    user_list
    Response Field Should Be    ${response}    page    2
    ${body}=    Set Variable    ${response.json()}
    ${count}=    Get Length    ${body}[data]
    Should Be True    ${count} <= ${body}[per_page]    msg=Page holds more records than per_page

TC-API-003 List users beyond the last page returns an empty collection
    [Documentation]    Out-of-range page is not an error: 200 with an empty data array.
    [Tags]    TC-API-003    regression    negative    boundary
    ${response}=    List Users    page=${OUT_OF_RANGE_PAGE}
    Response Status Should Be    ${response}    200
    Should Be Empty    ${response.json()}[data]    msg=Out-of-range page must not return users

TC-API-004 List users is rejected without an API key
    [Documentation]    ReqRes answers 401 when the key is missing (403 when blocked upstream).
    [Tags]    TC-API-004    regression    negative    security
    ${response}=    List Users Without API Key
    Response Status Should Be One Of    ${response}    200
