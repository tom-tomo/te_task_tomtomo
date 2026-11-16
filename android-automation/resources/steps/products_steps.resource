*** Settings ***
Documentation       Gherkin step definitions: products screen.
Resource            ../page_object/products/products_keyword.resource
Resource            ../page_object/navigation/navigation_keyword.resource


*** Keywords ***
the products screen should be displayed
    Products Screen Should Be Displayed

the user sorts products by "${sort_label}"
    Sort Products By    ${sort_label}

the first product price should be "${expected_price}"
    First Product Price Should Be    ${expected_price}

the first product name should be "${expected_name}"
    First Product Name Should Be    ${expected_name}

the user adds products to the cart
    [Arguments]    @{product_names}
    FOR    ${product_name}    IN    @{product_names}
        Add Product To Cart    ${product_name}
    END

the user removes "${product_name}" from the products screen
    Remove Product From Products Screen    ${product_name}

the cart badge should show "${expected_count}"
    Cart Badge Should Show    ${expected_count}

the cart badge should not be displayed
    Cart Badge Should Not Be Displayed
