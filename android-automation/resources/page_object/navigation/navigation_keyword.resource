*** Settings ***
Documentation       Screen component: header bar, side menu and cart icon.
Resource            ../../common/mobile_actions.resource
Resource            navigation_locator.resource


*** Keywords ***
Logout From Menu
    Tap Element    ${NAV_MENU_BUTTON}
    Tap Element    ${NAV_LOGOUT_ITEM}

Open Cart
    Tap Element    ${NAV_CART_BUTTON}

Cart Badge Should Show
    [Arguments]    ${expected_count}
    Element Text Should Equal    ${NAV_CART_BADGE}    ${expected_count}

Cart Badge Should Not Be Displayed
    Wait Until Page Does Not Contain Element    ${NAV_CART_BADGE}
