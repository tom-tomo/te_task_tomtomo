*** Settings ***
Documentation       Page component: header bar, burger menu and cart icon (present on every logged-in page).
Resource            ../../common/browser.resource
Resource            navigation_locator.resource


*** Keywords ***
Page Title Should Be
    [Arguments]    ${expected_title}
    Wait Until Element Is Visible    ${NAV_PAGE_TITLE}
    Element Text Should Be    ${NAV_PAGE_TITLE}    ${expected_title}

Logout From Menu
    Wait And Click    ${NAV_MENU_BUTTON}
    Wait And Click    ${NAV_LOGOUT_LINK}

Open Cart
    Wait And Click    ${NAV_CART_LINK}

Cart Badge Should Show
    [Arguments]    ${expected_count}
    Wait Until Element Is Visible    ${NAV_CART_BADGE}
    Element Text Should Be    ${NAV_CART_BADGE}    ${expected_count}

Cart Badge Should Not Be Displayed
    Wait Until Page Does Not Contain Element    ${NAV_CART_BADGE}
