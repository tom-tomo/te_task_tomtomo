*** Settings ***
Documentation       Page object: Products (inventory) page.
Resource            ../../common/browser.resource
Resource            ../navigation/navigation_keyword.resource
Resource            inventory_locator.resource
Resource            inventory_description.resource


*** Keywords ***
Inventory Page Should Be Displayed
    Page Title Should Be    ${INVENTORY_PAGE_TITLE}
    Location Should Contain    /inventory.html

Product Count Should Be
    [Arguments]    ${expected_count}
    Wait Until Element Is Visible    ${INVENTORY_ITEM}
    Page Should Contain Element    ${INVENTORY_ITEM}    limit=${expected_count}

Get Product Slug
    [Documentation]    "Sauce Labs Backpack" -> "sauce-labs-backpack" (used by the button ids).
    [Arguments]    ${product_name}
    ${slug}=    Evaluate    $product_name.strip().lower().replace(' ', '-')
    RETURN    ${slug}

Add Product To Cart
    [Arguments]    ${product_name}
    ${slug}=    Get Product Slug    ${product_name}
    Wait And Click    ${INVENTORY_ADD_BUTTON_PREFIX}${slug}
    Wait Until Element Is Visible    ${INVENTORY_REMOVE_BUTTON_PREFIX}${slug}

Remove Product From Inventory
    [Arguments]    ${product_name}
    ${slug}=    Get Product Slug    ${product_name}
    Wait And Click    ${INVENTORY_REMOVE_BUTTON_PREFIX}${slug}
    Wait Until Element Is Visible    ${INVENTORY_ADD_BUTTON_PREFIX}${slug}

Sort Products By
    [Arguments]    ${sort_label}
    Wait Until Element Is Visible    ${INVENTORY_SORT_DROPDOWN}
    Select From List By Label    ${INVENTORY_SORT_DROPDOWN}    ${sort_label}

Get Displayed Product Names
    ${names}=    Get Texts Of Elements    ${INVENTORY_ITEM_NAME}
    RETURN    ${names}

Get Displayed Product Prices
    ${price_texts}=    Get Texts Of Elements    ${INVENTORY_ITEM_PRICE}
    ${prices}=    Convert Prices To Numbers    ${price_texts}
    RETURN    ${prices}

Product Names Should Be Sorted
    [Arguments]    ${descending}=${FALSE}
    ${actual}=    Get Displayed Product Names
    ${expected}=    Evaluate    sorted($actual, reverse=$descending)
    Lists Should Be Equal    ${actual}    ${expected}    msg=Product names are not in the expected order

Product Prices Should Be Sorted
    [Arguments]    ${descending}=${FALSE}
    ${actual}=    Get Displayed Product Prices
    ${expected}=    Evaluate    sorted($actual, reverse=$descending)
    Lists Should Be Equal    ${actual}    ${expected}    msg=Product prices are not in the expected order
