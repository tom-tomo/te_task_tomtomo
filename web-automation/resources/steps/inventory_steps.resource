*** Settings ***
Documentation       Gherkin step definitions: products page.
Resource            ../page_object/inventory/inventory_keyword.resource
Resource            ../page_object/navigation/navigation_keyword.resource


*** Keywords ***
the products page should be displayed
    Inventory Page Should Be Displayed

all products should be listed
    Product Count Should Be    ${INVENTORY_PRODUCT_COUNT}

the user sorts products by "${sort_label}"
    Sort Products By    ${sort_label}

the products should be sorted by name ascending
    Product Names Should Be Sorted    descending=${FALSE}

the products should be sorted by name descending
    Product Names Should Be Sorted    descending=${TRUE}

the products should be sorted by price ascending
    Product Prices Should Be Sorted    descending=${FALSE}

the products should be sorted by price descending
    Product Prices Should Be Sorted    descending=${TRUE}

the user adds products to the cart
    [Arguments]    @{product_names}
    FOR    ${product_name}    IN    @{product_names}
        Add Product To Cart    ${product_name}
    END

the user removes "${product_name}" from the products page
    Remove Product From Inventory    ${product_name}

the cart badge should show "${expected_count}"
    Cart Badge Should Show    ${expected_count}

the cart badge should not be displayed
    Cart Badge Should Not Be Displayed
